/**
 * Email Service
 * High-level service for sending emails using templates
 */

import { createClient } from '@/lib/supabase/server';
import { sendEmail } from './send';
import { renderEmailTemplate } from './templateEngine';
import { renderEmailLayout } from './layout';
import type {
  EmailTemplate,
  EmailTemplateVersion,
  ComposeEmailOptions,
  EmailJobResult,
  EmailLanguage,
} from '@/types/email';

export interface SendTemplateEmailOptions {
  tenantId: string;
  templateKey: string;
  to: string | string[];
  variables: Record<string, any>;
  language?: EmailLanguage;
  priority?: 'urgent' | 'high' | 'normal' | 'low';
  scheduledFor?: Date;
  cc?: string | string[];
  bcc?: string | string[];
}

/**
 * Get email template with current version from database
 */
export async function getEmailTemplate(
  templateKey: string,
  tenantId: string,
  language: EmailLanguage = 'en',
  /** A client to read with (the admin client where there is no signed-in user); else the request's. */
  db?: any
): Promise<{
  template: EmailTemplate | null;
  version: EmailTemplateVersion | null;
  error?: string;
}> {
  try {
    const supabase = db ?? (await createClient());

    // Fetch template
    const { data: template, error: templateError } = await supabase
      .from('email_templates')
      .select('*')
      .eq('template_key', templateKey)
      .eq('tenant_id', tenantId)
      .eq('is_active', true)
      .single();

    if (templateError || !template) {
      return {
        template: null,
        version: null,
        error: `Template not found: ${templateKey}`,
      };
    }

    // Fetch current version for specified language
    const { data: version, error: versionError } = await supabase
      .from('email_template_versions')
      .select('*')
      .eq('template_id', template.id)
      .eq('language_code', language)
      .eq('is_current', true)
      .single();

    if (versionError || !version) {
      return {
        template,
        version: null,
        error: `Template version not found for language: ${language}`,
      };
    }

    return { template, version };
  } catch (error) {
    console.error('Error fetching email template:', error);
    return {
      template: null,
      version: null,
      error: error instanceof Error ? error.message : 'Unknown error',
    };
  }
}

/**
 * Queue email for sending
 */
export async function queueEmail(options: {
  tenantId: string;
  toEmail: string;
  toName?: string;
  userId?: string;
  templateId?: string;
  language: EmailLanguage;
  subject: string;
  bodyHtml: string;
  bodyText: string;
  templateVariables?: Record<string, any>;
  priority?: 'urgent' | 'high' | 'normal' | 'low';
  scheduledFor?: Date;
  triggerType?: 'automated' | 'manual' | 'scheduled' | 'api';
  triggerEvent?: string;
  cc?: string[];
  bcc?: string[];
  /** A client to write with (the admin client where there is no signed-in user); else the request's. */
  db?: any;
}): Promise<{ id: string } | { error: string }> {
  try {
    const supabase = options.db ?? (await createClient());

    const { data, error } = await supabase
      .from('email_queue')
      .insert({
        tenant_id: options.tenantId,
        to_email: options.toEmail,
        to_name: options.toName,
        user_id: options.userId,
        template_id: options.templateId,
        language_code: options.language,
        subject: options.subject,
        body_html: options.bodyHtml,
        body_text: options.bodyText,
        template_variables: options.templateVariables,
        priority: options.priority || 'normal',
        scheduled_for: options.scheduledFor?.toISOString(),
        trigger_type: options.triggerType || 'manual',
        trigger_event: options.triggerEvent,
        status: 'pending',
      })
      .select('id')
      .single();

    if (error || !data) {
      console.error('Error queueing email:', error);
      return { error: 'Failed to queue email' };
    }

    return { id: data.id };
  } catch (error) {
    console.error('Error queueing email:', error);
    return { error: error instanceof Error ? error.message : 'Unknown error' };
  }
}

/**
 * Send email using template
 * This is the main function to use for sending templated emails
 */
export async function sendTemplateEmail(
  options: SendTemplateEmailOptions,
  /**
   * A client to read the template and write the queue with: the admin client
   * where nobody is signed in (e.g. the end of a guest enrollment), so the
   * template is found and the email is marked sent (not sent again later).
   */
  db?: any
): Promise<EmailJobResult> {
  try {
    const {
      tenantId,
      templateKey,
      to,
      variables,
      language = 'en',
      priority = 'normal',
      scheduledFor,
      cc,
      bcc,
    } = options;

    // Get template from database
    const { template, version, error: fetchError } = await getEmailTemplate(
      templateKey,
      tenantId,
      language,
      db
    );

    if (fetchError || !template || !version) {
      console.error('Template fetch error:', fetchError);
      return {
        success: false,
        error: fetchError || 'Template not found',
      };
    }

    // Add default variables
    const allVariables = {
      ...variables,
      year: new Date().getFullYear(),
      language,
      isRTL: language === 'he',
      primaryColor: template.custom_styles?.primaryColor || '#667eea',
      secondaryColor: template.custom_styles?.secondaryColor || '#764ba2',
      logoUrl: template.custom_styles?.logoUrl,
      organizationName: variables.organizationName || 'Platform',
    };

    // Render template with variables
    const { html, text, error: renderError, missingVariables } = renderEmailTemplate(
      version.body_html,
      version.body_text,
      allVariables,
      template.variables as any
    );

    if (renderError) {
      console.error('Template render error:', renderError);
      return {
        success: false,
        error: `Template rendering failed: ${renderError}. Missing: ${missingVariables?.join(', ')}`,
      };
    }

    // The school's email frame (header, footer, colours), as the template
    // preview in the admin shows it. A template that is already a whole
    // email document is sent as it is.
    const finalHtml = /<html[\s>]|<body[\s>]/i.test(html) ? html : await withSchoolLayout(html, tenantId, language, variables.organizationName, db);

    // Render subject with variables
    const subjectTemplate = Handlebars.compile(version.subject);
    const subject = subjectTemplate(allVariables);

    // Queue email in database
    const queueResult = await queueEmail({
      tenantId,
      toEmail: Array.isArray(to) ? to[0] : to,
      toName: variables.userName || variables.userEmail,
      userId: variables.userId,
      templateId: template.id,
      language,
      subject,
      bodyHtml: finalHtml,
      bodyText: text,
      templateVariables: variables,
      priority,
      scheduledFor,
      triggerType: 'api',
      cc: Array.isArray(cc) ? cc : cc ? [cc] : undefined,
      bcc: Array.isArray(bcc) ? bcc : bcc ? [bcc] : undefined,
      db,
    });

    if ('error' in queueResult) {
      return {
        success: false,
        error: queueResult.error,
      };
    }

    // If not scheduled, send immediately
    if (!scheduledFor) {
      // The framed email (header, footer), the same one kept in the queue and
      // shown in the template preview. It used to send the bare template.
      const sendResult = await sendEmail({
        to,
        subject,
        html: finalHtml,
        text,
        cc,
        bcc,
        tenantId,
      });

      // Update queue status
      if (sendResult.success) {
        const supabase = db ?? (await createClient());
        await supabase
          .from('email_queue')
          .update({
            status: 'sent',
            sent_at: new Date().toISOString(),
            smtp_message_id: sendResult.messageId,
          })
          .eq('id', queueResult.id);
      } else {
        const supabase = db ?? (await createClient());
        await supabase
          .from('email_queue')
          .update({
            status: 'failed',
            failed_at: new Date().toISOString(),
            error_message: sendResult.error,
            attempts: 1,
          })
          .eq('id', queueResult.id);
      }

      return sendResult;
    }

    // Scheduled email - marked as pending
    return {
      success: true,
      message_id: queueResult.id,
    };
  } catch (error) {
    console.error('Error sending template email:', error);
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Unknown error',
    };
  }
}

/**
 * Send simple email without template (direct send)
 */
export async function sendSimpleEmail(options: {
  to: string | string[];
  subject: string;
  html: string;
  text: string;
  cc?: string | string[];
  bcc?: string | string[];
}): Promise<EmailJobResult> {
  return sendEmail(options);
}

// Import Handlebars for subject rendering
import Handlebars from 'handlebars';

/** A template's words inside the school's email frame (same branding order as the admin preview). */
async function withSchoolLayout(inner: string, tenantId: string, language: EmailLanguage, orgName: string | undefined, db?: any): Promise<string> {
  try {
    const supabase = db ?? (await createClient());
    const { data: t } = await supabase
      .from('tenants')
      .select('name, primary_color, email_primary_color, email_button_color, email_logo_url, logo_url, email_header_style, email_footer_text')
      .eq('id', tenantId)
      .maybeSingle();
    return renderEmailLayout(inner, {
      language: language === 'he' ? 'he' : 'en',
      organizationName: orgName || t?.name || undefined,
      primaryColor: t?.email_primary_color || t?.primary_color || undefined,
      buttonColor: t?.email_button_color || t?.email_primary_color || t?.primary_color || undefined,
      logoUrl: t?.email_logo_url || t?.logo_url || undefined,
      footerNote: t?.email_footer_text || undefined,
      headerStyle: (t?.email_header_style as 'logo' | 'text' | 'none' | undefined) || undefined,
    });
  } catch (err) {
    console.error('[email] layout failed; sending the template as it is', err);
    return inner;
  }
}
