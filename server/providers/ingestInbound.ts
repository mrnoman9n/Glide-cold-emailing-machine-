import { classifyInboundReply, runAutoLearnCycle } from '../ai.ts';
import { db } from '../db.ts';
import { sendDiscordNotification } from '../discord.ts';
import type { Mailbox } from '../types.ts';
import { broadcastToOrg } from '../ws.ts';
import type { FetchedInboundMessage } from './types.ts';

export async function ingestInboundMessages(
  organizationId: string,
  mailbox: Mailbox,
  messages: FetchedInboundMessage[]
): Promise<{ ingested: number }> {
  let ingested = 0;

  for (const inbound of messages) {
    const fromAddress = (inbound.fromEmail || '').trim().toLowerCase();
    if (!fromAddress || fromAddress === mailbox.email.toLowerCase()) continue;

    const subject = inbound.subject || '(No Subject)';
    const bodyText = (inbound.bodyText || '').trim();
    const bodyHtml = inbound.bodyHtml || '';
    const messageId = inbound.messageId || `inbound-${mailbox.id}-${Date.now()}`;
    const inReplyTo = inbound.inReplyTo || '';
    const receivedAt = inbound.receivedAt || new Date().toISOString();

    const isMailerDaemon =
      /mailer-daemon|postmaster/i.test(fromAddress) ||
      /undeliverable|delivery status notification|550 5\.1\.1/i.test(`${subject} ${bodyText}`);

    let lead = await db.findLeadByEmail(organizationId, fromAddress);
    if (!lead && isMailerDaemon) {
      const emailMatches = bodyText.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g) || [];
      for (const candidate of emailMatches) {
        const norm = candidate.toLowerCase();
        if (norm !== mailbox.email.toLowerCase() && !norm.includes('mailer-daemon')) {
          const found = await db.findLeadByEmail(organizationId, norm);
          if (found) {
            lead = found;
            break;
          }
        }
      }
    }

    // Only ingest conversations tied to tracked leads or direct replies to our outbound thread
    if (!lead && !inReplyTo) continue;

    const conv = await db.findOrCreateConversation(organizationId, {
      prospect_email: lead ? lead.email : fromAddress,
      prospect_name: lead
        ? `${lead.first_name} ${lead.last_name}`.trim() || lead.company_name || lead.email
        : inbound.fromName || fromAddress,
      lead_id: lead?.id || null,
      mailbox_id: mailbox.id,
      subject,
    });

    const added = await db.addMessage({
      organization_id: organizationId,
      conversation_id: conv.id,
      direction: 'inbound',
      from_email: fromAddress,
      to_email: mailbox.email,
      subject,
      body_text: bodyText,
      body_html: bodyHtml,
      message_id: messageId,
      in_reply_to: inReplyTo,
      received_at: receivedAt,
    });

    if (added.duplicate) continue;
    ingested++;

    let classificationResult = {
      classification: (isMailerDaemon ? 'Bounce' : 'Other') as Awaited<
        ReturnType<typeof classifyInboundReply>
      >['classification'],
      confidence: isMailerDaemon ? 99 : 60,
      reason: isMailerDaemon ? 'Detected delivery status notification.' : 'Pending AI classification.',
    };

    try {
      classificationResult = await classifyInboundReply(organizationId, {
        fromEmail: fromAddress,
        subject,
        bodyText,
      });
    } catch {
      // Keep fallback classification if AI unavailable
    }

    await db.updateConversation(organizationId, conv.id, {
      classification: classificationResult.classification,
      classification_confidence: classificationResult.confidence,
      classification_reason: classificationResult.reason,
      is_read: false,
      last_message_at: receivedAt,
    });

    if (lead) {
      if (classificationResult.classification === 'Bounce') {
        await db.updateLead(organizationId, lead.id, { outreach_status: 'bounced' });
        await db.markLeadCampaignsStatusByLead(organizationId, lead.id, 'bounced');
        await db.cancelPendingEmailsForLead(organizationId, lead.id);
        await db.addSuppressionRecord(organizationId, {
          email: lead.email,
          scope: 'global',
          campaign_id: null,
          reason: 'bounce',
          source: `${mailbox.provider}_bounce_detector`,
          notes: subject,
        });
        await db.recordEmailEvent({
          organization_id: organizationId,
          scheduled_email_id: null,
          campaign_id: conv.campaign_id,
          lead_id: lead.id,
          mailbox_id: mailbox.id,
          event_type: 'bounced',
          metadata: { subject },
        });
        await sendDiscordNotification(organizationId, {
          type: 'sending_error',
          title: `Bounce Detected: ${lead.company_name || lead.email}`,
          message: `${subject}\n${bodyText.slice(0, 350)}`,
          fields: [
            { name: 'Lead Email', value: lead.email, inline: true },
            { name: 'Mailbox', value: mailbox.email, inline: true },
          ],
        }).catch(() => {});
      } else if (classificationResult.classification === 'Unsubscribe') {
        await db.updateLead(organizationId, lead.id, { outreach_status: 'unsubscribed' });
        await db.markLeadCampaignsStatusByLead(organizationId, lead.id, 'unsubscribed');
        await db.cancelPendingEmailsForLead(organizationId, lead.id);
        await db.addSuppressionRecord(organizationId, {
          email: lead.email,
          scope: 'global',
          campaign_id: null,
          reason: 'unsubscribe',
          source: `${mailbox.provider}_reply`,
          notes: bodyText.slice(0, 200),
        });
        await db.recordEmailEvent({
          organization_id: organizationId,
          scheduled_email_id: null,
          campaign_id: conv.campaign_id,
          lead_id: lead.id,
          mailbox_id: mailbox.id,
          event_type: 'unsubscribed',
          metadata: { subject },
        });
        await sendDiscordNotification(organizationId, {
          type: 'inbound_reply',
          title: `Unsubscribe Reply: ${lead.company_name || lead.email}`,
          message: bodyText.slice(0, 400),
          fields: [
            { name: 'Prospect', value: `${lead.first_name} ${lead.last_name} (${lead.email})`, inline: true },
            { name: 'Action', value: 'Added to Global Suppression', inline: true },
          ],
        }).catch(() => {});
        runAutoLearnCycle(organizationId).catch(() => {});
      } else {
        const isHot = ['Interested', 'Positive', 'Meeting request'].includes(classificationResult.classification);
        await db.updateLead(organizationId, lead.id, { outreach_status: isHot ? 'interested' : 'replied' });
        await db.markLeadCampaignsStatusByLead(organizationId, lead.id, 'replied');
        await db.cancelPendingEmailsForLead(organizationId, lead.id);
        await db.recordEmailEvent({
          organization_id: organizationId,
          scheduled_email_id: null,
          campaign_id: conv.campaign_id,
          lead_id: lead.id,
          mailbox_id: mailbox.id,
          event_type: 'replied',
          metadata: { classification: classificationResult.classification },
        });

        await sendDiscordNotification(organizationId, {
          type:
            classificationResult.classification === 'Meeting request'
              ? 'meeting_request'
              : isHot
              ? 'interested_reply'
              : 'inbound_reply',
          title: `New Reply (${classificationResult.classification}): ${lead.company_name || lead.email}`,
          message: bodyText.slice(0, 600),
          fields: [
            { name: 'Prospect', value: `${lead.first_name} ${lead.last_name} (${lead.email})`, inline: true },
            { name: 'Company', value: lead.company_name || 'Unknown', inline: true },
            { name: 'AI Confidence', value: `${classificationResult.confidence}%`, inline: true },
            { name: 'Subject', value: subject.slice(0, 120), inline: false },
          ],
        }).catch(() => {});

        if (isHot || ['Objection', 'Not interested'].includes(classificationResult.classification)) {
          runAutoLearnCycle(organizationId).catch(() => {});
        }
      }
    } else {
      await sendDiscordNotification(organizationId, {
        type: 'inbound_reply',
        title: `New Reply (${classificationResult.classification}): ${fromAddress}`,
        message: bodyText.slice(0, 600),
        fields: [
          { name: 'From', value: fromAddress, inline: true },
          { name: 'Mailbox', value: mailbox.email, inline: true },
          { name: 'Subject', value: subject.slice(0, 120), inline: false },
        ],
      }).catch(() => {});
    }

    const log = await db.logActivity({
      organization_id: organizationId,
      actor_id: null,
      entity_type: 'conversation',
      entity_id: conv.id,
      action: 'reply_received',
      summary: `Inbound message from ${fromAddress} classified as ${classificationResult.classification} (${classificationResult.confidence}%)`,
      level: 'info',
    });

    broadcastToOrg(organizationId, 'reply:received', {
      conversationId: conv.id,
      classification: classificationResult.classification,
    });
    broadcastToOrg(organizationId, 'activity:logged', log);
  }

  return { ingested };
}
