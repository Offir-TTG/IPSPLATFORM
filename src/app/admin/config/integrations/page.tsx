'use client';

export const dynamic = 'force-dynamic';

import { useState, useEffect } from 'react';
import { AdminLayout } from '@/components/admin/AdminLayout';
import { useAdminLanguage } from '@/context/AppContext';
import { toast } from 'sonner';
import { STRIPE_KEY_FIELDS, STRIPE_WEBHOOK_URL, stripeKeyMismatch, type StripeMode } from '@/lib/integrations/stripe-keys';
import {
  FileSignature,
  CreditCard,
  Archive,
  Video,
  Mail,
  CheckCircle,
  XCircle,
  Loader2,
  Eye,
  EyeOff,
  TestTube,
  Save,
  Key,
  Globe,
  Shield,
  Settings,
  Plug,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';

/** How the cards are grouped. A group without `keys` takes any integration
 *  not listed elsewhere, so a new one still shows. */
const CARD_GROUPS: Array<{ id: string; labelKey: string; fallback: string; keys?: string[] }> = [
  { id: 'email', labelKey: 'admin.integrations.group.email', fallback: 'Email', keys: ['resend', 'smtp'] },
  { id: 'payments', labelKey: 'admin.integrations.group.payments', fallback: 'Payments', keys: ['stripe'] },
  { id: 'signatures', labelKey: 'admin.integrations.group.signatures', fallback: 'Signatures', keys: ['docusign'] },
  { id: 'video', labelKey: 'admin.integrations.group.video', fallback: 'Video meetings', keys: ['zoom', 'daily'] },
  { id: 'history', labelKey: 'admin.integrations.group.history', fallback: 'Order history', keys: ['keap'] },
  { id: 'other', labelKey: 'admin.integrations.group.other', fallback: 'Other' },
];
const GROUPED_KEYS = new Set(CARD_GROUPS.flatMap((g) => g.keys ?? []));

interface Integration {
  id: string;
  integration_key: string;
  integration_name: string;
  is_enabled: boolean;
  credentials: Record<string, any>;
  settings: Record<string, any>;
  webhook_url?: string;
  status?: 'connected' | 'disconnected' | 'error';
}

interface IntegrationConfig {
  key: string;
  name: string;
  description: string;
  icon: React.ReactNode;
  fields: {
    key: string;
    label: string;
    type: 'text' | 'password' | 'select' | 'url' | 'textarea';
    placeholder?: string;
    required?: boolean;
    options?: { value: string; label: string }[];
  }[];
  settings?: {
    key: string;
    label: string;
    type: 'text' | 'select' | 'toggle';
    placeholder?: string;
    options?: { value: string; label: string }[];
  }[];
}

export default function IntegrationsPage() {
  const { t, direction } = useAdminLanguage();
  const isRtl = direction === 'rtl';
  const [integrations, setIntegrations] = useState<Integration[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState<string | null>(null);
  const [testing, setTesting] = useState<string | null>(null);
  const [showCredentials, setShowCredentials] = useState<Record<string, boolean>>({});
  // Stripe keeps two sets of keys: Production (real money) and Test (the
  // sandbox). Which tab is open, and the reason under a key put in the wrong tab.
  const [stripeTab, setStripeTab] = useState<StripeMode>('live');
  const [stripeErrors, setStripeErrors] = useState<Record<string, string>>({});
  /** The saved name of a field: Stripe's keys are saved per tab. */
  const credKey = (integrationKey: string, fieldKey: string) =>
    integrationKey === 'stripe' && (STRIPE_KEY_FIELDS as readonly string[]).includes(fieldKey)
      ? `${stripeTab}_${fieldKey}`
      : fieldKey;
  const stripeKeyProblem = (field: string, value: string, mode: StripeMode): string | null => {
    if (!stripeKeyMismatch(field, value, mode)) return null;
    const which = `${mode === 'live' ? 'notLive' : 'notTest'}${field === 'secret_key' ? 'Secret' : 'Publishable'}`;
    const fallback = {
      notLiveSecret: 'This is not a live key. Production needs a key starting with sk_live_ or rk_live_.',
      notLivePublishable: 'This is not a live key. Production needs a key starting with pk_live_.',
      notTestSecret: 'This is not a test key. Test needs a key starting with sk_test_ or rk_test_.',
      notTestPublishable: 'This is not a test key. Test needs a key starting with pk_test_.',
    }[which] as string;
    return t(`admin.integrations.stripe.${which}`, fallback);
  };
  // The open integration, or null for the cards. Kept in the address (?i=)
  // so Back in the browser returns to the cards and a link opens one.
  const [activeTab, setActiveTab] = useState<string | null>(null);
  useEffect(() => {
    const read = () => setActiveTab(new URLSearchParams(window.location.search).get('i'));
    read();
    window.addEventListener('popstate', read);
    return () => window.removeEventListener('popstate', read);
  }, []);
  const openIntegration = (key: string | null) => {
    setActiveTab(key);
    window.history.pushState(null, '', key ? `?i=${encodeURIComponent(key)}` : window.location.pathname);
    window.scrollTo({ top: 0 });
  };
  const [windowWidth, setWindowWidth] = useState(typeof window !== 'undefined' ? window.innerWidth : 1024);

  // Responsive breakpoints
  const isMobile = windowWidth <= 640;
  const isTablet = windowWidth > 640 && windowWidth <= 768;
  const isDesktop = windowWidth > 768;

  useEffect(() => {
    const handleResize = () => setWindowWidth(window.innerWidth);
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  // Integration configurations
  const integrationConfigs: IntegrationConfig[] = [
    {
      // Keap is being retired: kept only to bring its orders and payments
      // into the history page (read-only), refreshed until the account closes.
      key: 'keap',
      name: 'Keap',
      description: t('admin.integrations.keap.description', 'Past orders and payments from Keap, brought in as history (read-only)'),
      icon: <Archive className="h-5 w-5" />,
      fields: [
        {
          key: 'api_key',
          label: t('admin.integrations.keap.apiKey', 'Service Account Key'),
          type: 'password',
          placeholder: t('admin.integrations.keap.apiKeyPlaceholder', 'Keap → Settings → API settings → Service Account Keys'),
          required: true,
        },
      ],
    },
    {
      key: 'docusign',
      name: 'DocuSign',
      description: t('admin.integrations.docusign.description', 'Electronic signature and agreement cloud platform'),
      icon: <FileSignature className="h-5 w-5" />,
      fields: [
        {
          key: 'account_id',
          label: t('admin.integrations.docusign.accountId', 'Account ID'),
          type: 'text',
          placeholder: t('admin.integrations.docusign.accountIdPlaceholder', 'Your DocuSign Account ID'),
          required: true
        },
        {
          key: 'integration_key',
          label: t('admin.integrations.docusign.integrationKey', 'Integration Key'),
          type: 'password',
          placeholder: t('admin.integrations.docusign.integrationKeyPlaceholder', 'Your DocuSign Integration Key'),
          required: true
        },
        {
          key: 'user_id',
          label: t('admin.integrations.docusign.userId', 'User ID (GUID)'),
          type: 'text',
          placeholder: t('admin.integrations.docusign.userIdPlaceholder', 'Your DocuSign User ID'),
          required: true
        },
        {
          key: 'private_key',
          label: t('admin.integrations.docusign.privateKey', 'RSA Private Key'),
          type: 'textarea',
          placeholder: t('admin.integrations.docusign.privateKeyPlaceholder', 'Paste your RSA Private Key (including BEGIN/END lines)'),
          required: true
        },
        {
          key: 'oauth_base_path',
          label: t('admin.integrations.docusign.oauthBasePath', 'OAuth Base Path'),
          type: 'select',
          required: true,
          options: [
            { value: 'https://account-d.docusign.com', label: t('admin.integrations.environment.sandbox', 'Demo/Sandbox') },
            { value: 'https://account.docusign.com', label: t('admin.integrations.environment.production', 'Production') }
          ]
        },
        {
          key: 'base_path',
          label: t('admin.integrations.docusign.apiBasePath', 'API Base Path'),
          type: 'select',
          required: true,
          options: [
            { value: 'https://demo.docusign.net/restapi', label: t('admin.integrations.environment.sandbox', 'Demo/Sandbox') },
            { value: 'https://www.docusign.net/restapi', label: t('admin.integrations.environment.production', 'Production') }
          ]
        },
        {
          key: 'webhook_secret',
          label: t('admin.integrations.docusign.webhookSecret', 'Webhook Secret (HMAC Key)'),
          type: 'password',
          placeholder: t('admin.integrations.docusign.webhookSecretPlaceholder', 'Optional: HMAC key from DocuSign Connect'),
          required: false
        }
      ],
      settings: [
        {
          key: 'auto_send',
          label: t('admin.integrations.docusign.autoSend', 'Auto-send envelopes'),
          type: 'toggle'
        },
        {
          key: 'reminder_days',
          label: t('admin.integrations.docusign.reminderDays', 'Reminder after (days)'),
          type: 'text',
          placeholder: '3'
        },
        {
          key: 'expiration_days',
          label: t('admin.integrations.docusign.expirationDays', 'Expiration after (days)'),
          type: 'text',
          placeholder: '30'
        }
      ]
    },
    {
      key: 'stripe',
      name: 'Stripe',
      description: t('admin.integrations.stripe.description', 'Online payment processing platform'),
      icon: <CreditCard className="h-5 w-5" />,
      fields: [
        {
          key: 'secret_key',
          label: t('admin.integrations.stripe.secretKey', 'Secret Key'),
          type: 'password',
          placeholder: `sk_${stripeTab}_...`,
          required: true
        },
        {
          key: 'publishable_key',
          label: t('admin.integrations.stripe.publishableKey', 'Publishable Key'),
          type: 'text',
          placeholder: `pk_${stripeTab}_...`,
          required: true
        },
        {
          key: 'webhook_secret',
          label: t('admin.integrations.stripe.webhookSecret', 'Webhook Signing Secret'),
          type: 'password',
          placeholder: 'whsec_...',
          required: false
        }
      ],
      settings: [
        {
          key: 'currency',
          label: t('admin.integrations.stripe.currency', 'Default Currency'),
          type: 'select',
          options: [
            { value: 'usd', label: 'USD' },
            { value: 'eur', label: 'EUR' },
            { value: 'gbp', label: 'GBP' },
            { value: 'ils', label: 'ILS' }
          ]
        },
        {
          key: 'statement_descriptor',
          label: t('admin.integrations.stripe.statementDescriptor', 'Statement Descriptor'),
          type: 'text',
          placeholder: t('admin.integrations.stripe.statementDescriptorPlaceholder', 'Your Company Name')
        }
      ]
    },
    {
      key: 'zoom',
      name: 'Zoom',
      description: t('admin.integrations.zoom.description', 'Video conferencing and online meetings'),
      icon: <Video className="h-5 w-5" />,
      fields: [
        {
          key: 'account_id',
          label: t('admin.integrations.zoom.accountId', 'Account ID'),
          type: 'text',
          placeholder: t('admin.integrations.zoom.accountIdPlaceholder', 'Your Zoom Account ID'),
          required: true
        },
        {
          key: 'client_id',
          label: t('admin.integrations.zoom.clientId', 'Client ID'),
          type: 'text',
          placeholder: t('admin.integrations.zoom.clientIdPlaceholder', 'Your Zoom Client ID'),
          required: true
        },
        {
          key: 'client_secret',
          label: t('admin.integrations.zoom.clientSecret', 'Client Secret'),
          type: 'password',
          placeholder: t('admin.integrations.zoom.clientSecretPlaceholder', 'Your Zoom Client Secret'),
          required: true
        },
        {
          key: 'sdk_key',
          label: t('admin.integrations.zoom.sdkKey', 'SDK Key'),
          type: 'text',
          placeholder: t('admin.integrations.zoom.sdkKeyPlaceholder', 'Your Zoom SDK Key'),
          required: false
        },
        {
          key: 'sdk_secret',
          label: t('admin.integrations.zoom.sdkSecret', 'SDK Secret'),
          type: 'password',
          placeholder: t('admin.integrations.zoom.sdkSecretPlaceholder', 'Your Zoom SDK Secret'),
          required: false
        },
        {
          // Webhook signature verification — Zoom signs every webhook payload
          // with HMAC-SHA256 using this token, and the platform's webhook
          // handler at /api/webhooks/zoom verifies it before processing.
          // Also required for Zoom's URL-validation challenge when adding
          // an event subscription. Copy from Zoom Marketplace → your S2S
          // app → Feature → Event Subscriptions → Secret Token.
          key: 'webhook_secret_token',
          label: t('admin.integrations.zoom.webhookSecretToken', 'Webhook Secret Token'),
          type: 'password',
          placeholder: t('admin.integrations.zoom.webhookSecretTokenPlaceholder', 'Copy from Zoom → Event Subscriptions'),
          required: false
        }
      ],
      settings: [
        {
          key: 'default_meeting_duration',
          label: t('admin.integrations.zoom.defaultDuration', 'Default Meeting Duration (minutes)'),
          type: 'text',
          placeholder: '60'
        },
        {
          key: 'auto_recording',
          label: t('admin.integrations.zoom.autoRecording', 'Auto Recording'),
          type: 'select',
          options: [
            { value: 'none', label: t('admin.integrations.zoom.recordingNone', 'None') },
            { value: 'local', label: t('admin.integrations.zoom.recordingLocal', 'Local') },
            { value: 'cloud', label: t('admin.integrations.zoom.recordingCloud', 'Cloud') }
          ]
        }
      ]
    },
    {
      key: 'daily',
      name: 'Daily.co',
      description: t('admin.integrations.daily.description', 'Video calling platform with automatic host assignment'),
      icon: <Video className="h-5 w-5" />,
      fields: [
        {
          key: 'api_key',
          label: t('admin.integrations.daily.apiKey', 'API Key'),
          type: 'password',
          placeholder: t('admin.integrations.daily.apiKeyPlaceholder', 'Your Daily.co API Key'),
          required: true
        }
      ],
      settings: [
        {
          key: 'subdomain',
          label: t('admin.integrations.daily.subdomain', 'Subdomain'),
          type: 'text',
          placeholder: t('admin.integrations.daily.subdomainPlaceholder', 'yourname (for yourname.daily.co)')
        },
        {
          key: 'default_room_privacy',
          label: t('admin.integrations.daily.roomPrivacy', 'Default Room Privacy'),
          type: 'select',
          options: [
            { value: 'private', label: t('admin.integrations.daily.privacyPrivate', 'Private (requires token)') },
            { value: 'public', label: t('admin.integrations.daily.privacyPublic', 'Public') }
          ]
        },
        {
          key: 'enable_recording',
          label: t('admin.integrations.daily.enableRecording', 'Enable Cloud Recording'),
          type: 'toggle'
        },
        {
          key: 'default_expiry_hours',
          label: t('admin.integrations.daily.expiryHours', 'Room Expiry (hours)'),
          type: 'text',
          placeholder: '24'
        }
      ]
    },
    {
      key: 'resend',
      name: 'Resend',
      description: t('admin.integrations.resend.description', 'Sends every email from the platform, and reports bounces'),
      icon: <Mail className="h-5 w-5" />,
      fields: [
        {
          key: 'api_key',
          label: t('admin.integrations.resend.apiKey', 'API Key'),
          type: 'password',
          placeholder: 're_…',
          required: true
        },
        {
          key: 'from_email',
          label: t('admin.integrations.resend.fromEmail', 'Sender email'),
          type: 'text',
          placeholder: 'noreply@yourdomain.com',
          required: true
        },
        {
          key: 'from_name',
          label: t('admin.integrations.resend.fromName', 'Sender name'),
          type: 'text',
          placeholder: t('admin.integrations.resend.fromNamePlaceholder', 'Your organization'),
          required: true
        },
        {
          key: 'webhook_secret',
          label: t('admin.integrations.resend.webhookSecret', 'Webhook signing secret'),
          type: 'password',
          placeholder: 'whsec_…'
        }
      ]
    },
    {
      key: 'smtp',
      name: 'SMTP',
      description: t(
        'admin.integrations.smtp.description',
        'Sends email through your own mail server when Resend isn\'t set up or isn\'t working'
      ),
      icon: <Mail className="h-5 w-5" />,
      fields: [
        {
          key: 'host',
          label: t('admin.integrations.smtp.host', 'Mail server'),
          type: 'text',
          placeholder: 'smtp.gmail.com',
          required: true
        },
        {
          key: 'port',
          label: t('admin.integrations.smtp.port', 'Port'),
          type: 'text',
          placeholder: '587',
          required: true
        },
        {
          key: 'security',
          label: t('admin.integrations.smtp.security', 'Security'),
          type: 'select',
          required: true,
          options: [
            { value: 'tls', label: t('admin.integrations.smtp.securityTls', 'STARTTLS (usually port 587)') },
            { value: 'ssl', label: t('admin.integrations.smtp.securitySsl', 'SSL/TLS (usually port 465)') },
            { value: 'none', label: t('admin.integrations.smtp.securityNone', 'None (not recommended)') }
          ]
        },
        {
          key: 'username',
          label: t('admin.integrations.smtp.username', 'Username'),
          type: 'text',
          placeholder: 'you@yourdomain.com'
        },
        {
          key: 'password',
          label: t('admin.integrations.smtp.password', 'Password'),
          type: 'password',
          placeholder: t('admin.integrations.smtp.passwordPlaceholder', 'For Gmail, an app password')
        },
        {
          key: 'from_email',
          label: t('admin.integrations.smtp.fromEmail', 'Sender email'),
          type: 'text',
          placeholder: 'noreply@yourdomain.com',
          required: true
        },
        {
          key: 'from_name',
          label: t('admin.integrations.smtp.fromName', 'Sender name'),
          type: 'text',
          placeholder: t('admin.integrations.resend.fromNamePlaceholder', 'Your organization')
        }
      ]
    }
  ];

  useEffect(() => {
    fetchIntegrations();
  }, []);

  const fetchIntegrations = async () => {
    try {
      const response = await fetch('/api/admin/integrations');
      if (response.ok) {
        const data = await response.json();
        setIntegrations(data);
      }
    } catch (error) {
      console.error('Error fetching integrations:', error);
      toast.error(t('admin.integrations.errors.loadFailed', 'Failed to load integrations'));
    } finally {
      setLoading(false);
    }
  };

  const handleSave = async (integrationKey: string) => {
    setSaving(integrationKey);
    try {
      const integration = integrations.find(i => i.integration_key === integrationKey);
      const config = integrationConfigs.find(c => c.key === integrationKey);

      // Stripe: a key in the wrong tab stops the save, with the reason under it.
      if (integrationKey === 'stripe') {
        const found: Record<string, string> = {};
        for (const mode of ['live', 'test'] as const) {
          for (const field of STRIPE_KEY_FIELDS) {
            const value = integration?.credentials?.[`${mode}_${field}`];
            if (typeof value !== 'string' || value.startsWith('••••')) continue;
            const problem = stripeKeyProblem(field, value.trim(), mode);
            if (problem) found[`${mode}_${field}`] = problem;
          }
        }
        setStripeErrors(found);
        const first = Object.keys(found)[0];
        if (first) {
          setStripeTab(first.startsWith('live_') ? 'live' : 'test');
          toast.error(found[first]);
          return;
        }
      }

      // If no integration exists, create a default one
      const dataToSave = integration || {
        integration_key: integrationKey,
        integration_name: config?.name || integrationKey,
        is_enabled: false,
        credentials: {},
        settings: {}
      };

      const response = await fetch(`/api/admin/integrations/${integrationKey}`, {
        method: 'PUT', // Always use PUT since the API handles both create and update
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          ...dataToSave,
          integration_key: integrationKey,
          integration_name: config?.name || integrationKey
        }),
      });

      if (response.ok) {
        toast.success(t('admin.integrations.success.saved', `${config?.name || integrationKey} configuration saved successfully`));
        await fetchIntegrations();
      } else {
        const errorData = await response.json();
        if (integrationKey === 'stripe' && errorData.fieldErrors) {
          const found: Record<string, string> = {};
          for (const name of Object.keys(errorData.fieldErrors)) {
            const [mode, ...rest] = name.split('_');
            found[name] = stripeKeyProblem(rest.join('_'), 'x', mode as StripeMode) || errorData.fieldErrors[name];
          }
          setStripeErrors(found);
          const first = Object.keys(found)[0];
          if (first) setStripeTab(first.startsWith('live_') ? 'live' : 'test');
        }
        throw new Error(errorData.error || 'Failed to save configuration');
      }
    } catch (error) {
      console.error('Error saving integration:', error);
      toast.error(t('admin.integrations.errors.saveFailed', `Failed to save ${integrationKey} configuration: ${error instanceof Error ? error.message : 'Unknown error'}`));
    } finally {
      setSaving(null);
    }
  };

  const handleTest = async (integrationKey: string) => {
    setTesting(integrationKey);
    try {
      // Stripe tests the tab that's open: Production or Test.
      const response = await fetch(`/api/admin/integrations/${integrationKey}/test`, {
        method: 'POST',
        ...(integrationKey === 'stripe'
          ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mode: stripeTab }) }
          : {}),
      });

      const result = await response.json();

      if (response.ok && result.success) {
        // Use integration-specific translation if available
        const messageKey = `admin.integrations.${integrationKey}.connectionSuccessful`;
        toast.success(result.message || t(messageKey, `${integrationKey} connection test successful`));
        setIntegrations(prev =>
          prev.map(i =>
            i.integration_key === integrationKey
              ? { ...i, status: 'connected' }
              : i
          )
        );
      } else {
        // Check for consent_required error
        if (result.error?.includes('consent_required')) {
          const integration = integrations.find(i => i.integration_key === integrationKey);
          if (integration?.credentials?.integration_key && integration?.credentials?.oauth_base_path) {
            const consentUrl = `${integration.credentials.oauth_base_path}/oauth/auth?response_type=code&scope=signature%20impersonation&client_id=${integration.credentials.integration_key}&redirect_uri=${window.location.origin}/admin/config/integrations`;

            // Show consent URL in toast
            toast.error(
              <div>
                <p>DocuSign consent required.</p>
                <a href={consentUrl} target="_blank" rel="noopener noreferrer" style={{ color: '#3b82f6', textDecoration: 'underline' }}>
                  Click here to grant consent
                </a>
              </div>,
              { duration: 10000 }
            );
          } else {
            toast.error('DocuSign consent required. Please fill in Integration Key and OAuth Base Path first.');
          }
        } else {
          toast.error(result.error || result.message || 'Connection test failed');
        }
        throw new Error(result.error || result.message || 'Connection test failed');
      }
    } catch (error) {
      console.error('Error testing integration:', error);
      toast.error(t('admin.integrations.errors.testFailed', `${integrationKey} connection test failed`));
      setIntegrations(prev =>
        prev.map(i =>
          i.integration_key === integrationKey
            ? { ...i, status: 'error' }
            : i
        )
      );
    } finally {
      setTesting(null);
    }
  };

  const updateIntegrationField = (
    integrationKey: string,
    fieldType: 'credentials' | 'settings',
    fieldKey: string,
    value: any
  ) => {
    if (integrationKey === 'stripe' && stripeErrors[fieldKey]) {
      setStripeErrors(prev => {
        const next = { ...prev };
        delete next[fieldKey];
        return next;
      });
    }
    setIntegrations(prev => {
      const existing = prev.find(i => i.integration_key === integrationKey);
      if (existing) {
        return prev.map(i =>
          i.integration_key === integrationKey
            ? {
                ...i,
                [fieldType]: {
                  ...i[fieldType],
                  [fieldKey]: value
                }
              }
            : i
        );
      } else {
        const config = integrationConfigs.find(c => c.key === integrationKey);
        return [...prev, {
          id: '',
          integration_key: integrationKey,
          integration_name: config?.name || integrationKey,
          is_enabled: false,
          credentials: fieldType === 'credentials' ? { [fieldKey]: value } : {},
          settings: fieldType === 'settings' ? { [fieldKey]: value } : {}
        }];
      }
    });
  };

  const toggleIntegration = (integrationKey: string) => {
    setIntegrations(prev => {
      const existing = prev.find(i => i.integration_key === integrationKey);
      if (existing) {
        return prev.map(i =>
          i.integration_key === integrationKey
            ? { ...i, is_enabled: !i.is_enabled }
            : i
        );
      } else {
        const config = integrationConfigs.find(c => c.key === integrationKey);
        return [...prev, {
          id: '',
          integration_key: integrationKey,
          integration_name: config?.name || integrationKey,
          is_enabled: true,
          credentials: {},
          settings: {}
        }];
      }
    });
  };

  const getIntegrationData = (integrationKey: string): Integration | undefined => {
    return integrations.find(i => i.integration_key === integrationKey);
  };

  if (loading) {
    return (
      <AdminLayout>
        <div className="flex items-center justify-center min-h-[400px]">
          <div className="h-12 w-12 border-4 border-primary border-t-transparent rounded-full animate-spin" />
        </div>
      </AdminLayout>
    );
  }

  return (
    <AdminLayout>
      <div className="max-w-6xl p-4 md:p-6" style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
        {/* Header */}
        <div style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '1rem'
        }}>
          <div>
            <h1 style={{
              fontSize: '1.875rem',
              fontWeight: 'bold',
              marginBottom: '0.5rem'
            }}>
              {t('admin.integrations.title', 'Integrations')}
            </h1>
            <p style={{ color: 'hsl(var(--muted-foreground))' }}>
              {t('admin.integrations.description', 'Connect and configure third-party services to enhance your platform capabilities')}
            </p>
          </div>
          <div style={{
            display: 'flex',
            alignItems: 'center',
            gap: '0.5rem',
            color: 'hsl(var(--muted-foreground))'
          }}>
            <Plug className="h-5 w-5" />
            <span>{integrations.filter(i => i.is_enabled).length} {t('admin.integrations.active', 'active')}</span>
          </div>
        </div>

        {/* Security Notice */}
        <div style={{
          padding: '1rem',
          backgroundColor: 'hsl(var(--accent))',
          borderRadius: 'calc(var(--radius) * 1.5)',
          border: '1px solid hsl(var(--border))',
          display: 'flex',
          gap: '0.75rem'
        }}>
          <Shield className="h-4 w-4" style={{ marginTop: '2px', flexShrink: 0 }} />
          <p style={{ fontSize: 'var(--font-size-sm)' }}>
            {t('admin.integrations.securityNote', 'All credentials are encrypted and stored securely. We recommend using API keys with minimal required permissions.')}
          </p>
        </div>

        {/* Integrations as cards, like the Settings page. A card opens that
            integration's settings in place of the cards. */}
        {!activeTab && (
          <div className="space-y-8">
            {CARD_GROUPS.map((group) => {
              const items = integrationConfigs.filter((c) =>
                group.keys ? group.keys.includes(c.key) : !GROUPED_KEYS.has(c.key),
              );
              if (items.length === 0) return null;
              return (
                <section key={group.id}>
                  <h2 className="mb-3 text-sm font-semibold text-muted-foreground">
                    {t(group.labelKey, group.fallback)}
                  </h2>
                  <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                    {items.map((config) => {
                      const integration = getIntegrationData(config.key);
                      const filledIn = config.fields
                        .filter((field) => field.required)
                        .every((field) => integration?.credentials?.[credKey(config.key, field.key)]);
                      const state = integration?.is_enabled && filledIn ? 'on' : filledIn ? 'off' : 'missing';
                      const Arrow = isRtl ? ChevronLeft : ChevronRight;
                      return (
                        <button
                          key={config.key}
                          type="button"
                          onClick={() => openIntegration(config.key)}
                          className="group flex items-start gap-4 rounded-2xl border border-border bg-card p-4 text-start transition-colors hover:border-primary/50 hover:shadow-sm"
                        >
                          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
                            {config.icon}
                          </span>
                          <span className="min-w-0 flex-1">
                            <h3 className="text-base font-semibold">{config.name}</h3>
                            <span className="mt-0.5 block text-sm text-muted-foreground [overflow-wrap:anywhere]">
                              {config.description}
                            </span>
                            <span className="mt-1.5 inline-flex items-center gap-1.5 text-sm font-medium">
                              <span
                                aria-hidden
                                className={`h-2 w-2 rounded-full ${
                                  state === 'on' ? 'bg-green-600' : state === 'off' ? 'bg-gray-400' : 'bg-orange-500'
                                }`}
                              />
                              {state === 'on'
                                ? t('admin.integrations.status.connected', 'Connected')
                                : state === 'off'
                                  ? t('admin.integrations.status.off', 'Off')
                                  : t('admin.integrations.status.notSetUp', 'Not set up')}
                            </span>
                          </span>
                          <Arrow className="h-4 w-4 shrink-0 self-center text-muted-foreground group-hover:text-foreground" aria-hidden />
                        </button>
                      );
                    })}
                  </div>
                </section>
              );
            })}
          </div>
        )}

        {activeTab && (
        <div style={{
          backgroundColor: 'hsl(var(--card))',
          borderRadius: 'calc(var(--radius) * 1.5)',
          border: '1px solid hsl(var(--border))',
          overflow: 'hidden'
        }}>
          <div className="border-b border-border px-4 py-2">
            <button
              type="button"
              onClick={() => openIntegration(null)}
              className="inline-flex min-h-9 items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
            >
              {isRtl ? <ChevronRight className="h-4 w-4" aria-hidden /> : <ChevronLeft className="h-4 w-4" aria-hidden />}
              {t('admin.integrations.allIntegrations', 'All integrations')}
            </button>
          </div>

          {/* Tab Content */}
          {integrationConfigs.map(config => {
            const integration = getIntegrationData(config.key);
            const isEnabled = integration?.is_enabled || false;
            const status = integration?.status || 'disconnected';
            const webhookUrl = config.key === 'stripe'
              ? STRIPE_WEBHOOK_URL[stripeTab]
              : `${typeof window !== 'undefined' ? window.location.origin : ''}/api/webhooks/${config.key}`;

            // Check if required credentials are filled
            const hasRequiredCredentials = config.fields
              .filter(field => field.required)
              .every(field => integration?.credentials?.[credKey(config.key, field.key)]);

            return (
              <div
                key={config.key}
                style={{
                  display: activeTab === config.key ? 'block' : 'none',
                  padding: isMobile ? '1rem' : '1.5rem'
                }}
              >
                {/* Integration Header */}
                <div style={{
                  display: 'flex',
                  flexDirection: isMobile ? 'column' : 'row',
                  alignItems: isMobile ? 'stretch' : 'flex-start',
                  justifyContent: 'space-between',
                  marginBottom: '1.5rem',
                  paddingBottom: '1.5rem',
                  borderBottom: '1px solid hsl(var(--border))',
                  gap: isMobile ? '1rem' : '0'
                }}>
                  <div style={{ display: 'flex', gap: '1rem', alignItems: 'flex-start' }}>
                    <div style={{
                      width: '48px',
                      height: '48px',
                      minWidth: '48px',
                      borderRadius: 'calc(var(--radius) * 1.5)',
                      backgroundColor: 'hsl(var(--accent))',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center'
                    }}>
                      {config.icon}
                    </div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <h2 style={{ fontSize: '1.25rem', fontWeight: '600', marginBottom: '0.25rem' }}>
                        {config.name}
                      </h2>
                      <p style={{
                        color: 'hsl(var(--muted-foreground))',
                        fontSize: 'var(--font-size-sm)',
                        wordBreak: 'break-word'
                      }}>
                        {config.description}
                      </p>
                    </div>
                  </div>
                  <div style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '1rem',
                    justifyContent: isMobile ? 'space-between' : 'flex-end',
                    flexShrink: 0
                  }}>
                    {/* Status Badge */}
                    <div style={{
                      padding: '0.25rem 0.75rem',
                      borderRadius: 'calc(var(--radius) * 1)',
                      backgroundColor: status === 'connected'
                        ? 'hsl(142.1 76.2% 36.3% / 0.1)'
                        : status === 'error'
                        ? 'hsl(var(--destructive) / 0.1)'
                        : 'hsl(var(--muted))',
                      color: status === 'connected'
                        ? 'hsl(142.1 76.2% 36.3%)'
                        : status === 'error'
                        ? 'hsl(var(--destructive))'
                        : 'hsl(var(--muted-foreground))',
                      fontSize: 'var(--font-size-xs)',
                      fontWeight: '500',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.25rem',
                      whiteSpace: 'nowrap'
                    }}>
                      {status === 'connected' && <CheckCircle className="h-3 w-3" />}
                      {status === 'error' && <XCircle className="h-3 w-3" />}
                      {status === 'connected' ? t('admin.integrations.status.connected', 'Connected') :
                       status === 'error' ? t('admin.integrations.status.error', 'Error') :
                       t('admin.integrations.status.disconnected', 'Disconnected')}
                    </div>
                    {/* Enable/Disable Toggle */}
                    <button
                      onClick={() => toggleIntegration(config.key)}
                      style={{
                        width: '44px',
                        height: '24px',
                        borderRadius: '9999px',
                        backgroundColor: isEnabled ? 'hsl(var(--primary))' : 'hsl(var(--muted))',
                        border: 'none',
                        cursor: 'pointer',
                        position: 'relative',
                        transition: 'background-color 0.2s'
                      }}
                    >
                      <div style={{
                        width: '20px',
                        height: '20px',
                        borderRadius: '50%',
                        backgroundColor: 'white',
                        position: 'absolute',
                        top: '2px',
                        transition: 'transform 0.2s',
                        transform: isEnabled
                          ? (isRtl ? 'translateX(-20px)' : 'translateX(20px)')
                          : 'translateX(2px)'
                      }} />
                    </button>
                  </div>
                </div>

                {/* Credentials Section */}
                <div style={{ marginBottom: '1.5rem' }}>
                  <div style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    marginBottom: '1rem'
                  }}>
                    <h3 style={{
                      fontSize: 'var(--font-size-sm)',
                      fontWeight: '600',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.5rem'
                    }}>
                      <Key className="h-4 w-4" />
                      {t('admin.integrations.credentials', 'API Credentials')}
                    </h3>
                    <button
                      onClick={() => setShowCredentials(prev => ({
                        ...prev,
                        [config.key]: !prev[config.key]
                      }))}
                      style={{
                        padding: '0.25rem 0.75rem',
                        borderRadius: 'calc(var(--radius) * 1)',
                        backgroundColor: 'transparent',
                        border: '1px solid hsl(var(--border))',
                        cursor: 'pointer',
                        fontSize: 'var(--font-size-xs)',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '0.25rem',
                        transition: 'background-color 0.2s'
                      }}
                      onMouseEnter={(e) => e.currentTarget.style.backgroundColor = 'hsl(var(--accent))'}
                      onMouseLeave={(e) => e.currentTarget.style.backgroundColor = 'transparent'}
                    >
                      {showCredentials[config.key] ? (
                        <><EyeOff className="h-3 w-3" /> {t('admin.integrations.hide', 'Hide')}</>
                      ) : (
                        <><Eye className="h-3 w-3" /> {t('admin.integrations.show', 'Show')}</>
                      )}
                    </button>
                  </div>

                  {config.key === 'stripe' && (
                    <>
                      <div role="tablist" style={{
                        display: 'flex',
                        gap: '0.375rem',
                        padding: '0.25rem',
                        borderRadius: 'calc(var(--radius) * 1.5)',
                        backgroundColor: 'hsl(var(--muted))',
                        marginBottom: '0.875rem'
                      }}>
                        {(['live', 'test'] as const).map(mode => (
                          <button
                            key={mode}
                            type="button"
                            role="tab"
                            aria-selected={stripeTab === mode}
                            onClick={() => setStripeTab(mode)}
                            style={{
                              flex: 1,
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              gap: '0.5rem',
                              padding: '0.5rem 0.75rem',
                              borderRadius: 'var(--radius)',
                              border: 'none',
                              cursor: 'pointer',
                              fontSize: 'var(--font-size-sm)',
                              fontWeight: 600,
                              backgroundColor: stripeTab === mode ? 'hsl(var(--background))' : 'transparent',
                              color: stripeTab === mode ? 'hsl(var(--foreground))' : 'hsl(var(--muted-foreground))',
                              boxShadow: stripeTab === mode ? '0 1px 2px rgb(0 0 0 / 0.12)' : 'none'
                            }}
                          >
                            <span aria-hidden style={{
                              width: '8px',
                              height: '8px',
                              borderRadius: '50%',
                              backgroundColor: mode === 'live' ? 'hsl(152 80% 26%)' : 'hsl(35 100% 34%)'
                            }} />
                            {mode === 'live'
                              ? t('admin.integrations.stripe.tabLive', 'Production')
                              : t('admin.integrations.stripe.tabTest', 'Test')}
                          </button>
                        ))}
                      </div>
                      <div style={{
                        padding: '0.75rem 0.875rem',
                        borderRadius: 'calc(var(--radius) * 1.5)',
                        marginBottom: '1rem',
                        fontSize: 'var(--font-size-sm)',
                        backgroundColor: stripeTab === 'live' ? 'hsl(152 60% 40% / 0.12)' : 'hsl(38 100% 50% / 0.14)'
                      }}>
                        <strong style={{ display: 'block' }}>
                          {stripeTab === 'live'
                            ? t('admin.integrations.stripe.liveTitle', 'Real money. Used by the live portal.')
                            : t('admin.integrations.stripe.testTitle', 'Sandbox. No real money.')}
                        </strong>
                        {stripeTab === 'live'
                          ? t('admin.integrations.stripe.liveBody', 'portal.iparentingschool.com charges clients with these keys.')
                          : t('admin.integrations.stripe.testBody', 'Used on your computer (localhost) and on uat. Pay with card 4242 4242 4242 4242.')}
                      </div>
                    </>
                  )}

                  <div style={{
                    display: 'grid',
                    gridTemplateColumns: isDesktop ? 'repeat(2, 1fr)' : '1fr',
                    gap: '1rem'
                  }}>
                    {config.fields.map(field => (
                      <div
                        key={field.key}
                        style={{
                          gridColumn: field.type === 'textarea' ? 'span 2' : undefined
                        }}
                      >
                        <label style={{
                          display: 'block',
                          fontSize: 'var(--font-size-sm)',
                          fontWeight: '500',
                          marginBottom: '0.25rem'
                        }}>
                          {field.label}
                          {field.required && <span style={{ color: 'hsl(var(--destructive))', marginLeft: '0.25rem' }}>*</span>}
                        </label>

                        {field.type === 'select' ? (
                          <select
                            value={integration?.credentials?.[credKey(config.key, field.key)] || ''}
                            onChange={(e) => updateIntegrationField(
                              config.key,
                              'credentials',
                              credKey(config.key, field.key),
                              e.target.value
                            )}
                            style={{
                              width: '100%',
                              padding: '0.5rem 0.75rem',
                              borderRadius: 'calc(var(--radius) * 1.5)',
                              border: '1px solid hsl(var(--border))',
                              backgroundColor: 'hsl(var(--background))',
                              fontSize: 'var(--font-size-sm)',
                              cursor: 'pointer'
                            }}
                          >
                            <option value="">{t('admin.integrations.select', 'Select')} {field.label}</option>
                            {field.options?.map(option => (
                              <option key={option.value} value={option.value}>
                                {option.label}
                              </option>
                            ))}
                          </select>
                        ) : field.type === 'textarea' ? (
                          <textarea
                            placeholder={field.placeholder}
                            value={integration?.credentials?.[credKey(config.key, field.key)] || ''}
                            onChange={(e) => updateIntegrationField(
                              config.key,
                              'credentials',
                              credKey(config.key, field.key),
                              e.target.value
                            )}
                            style={{
                              width: '100%',
                              minHeight: '100px',
                              padding: '0.5rem 0.75rem',
                              borderRadius: 'calc(var(--radius) * 1.5)',
                              border: '1px solid hsl(var(--border))',
                              backgroundColor: 'hsl(var(--background))',
                              fontSize: 'var(--font-size-sm)',
                              fontFamily: 'monospace'
                            }}
                          />
                        ) : (
                          <input
                            type={
                              field.type === 'password' && !showCredentials[config.key]
                                ? 'password'
                                : 'text'
                            }
                            placeholder={field.placeholder}
                            value={integration?.credentials?.[credKey(config.key, field.key)] || ''}
                            onChange={(e) => updateIntegrationField(
                              config.key,
                              'credentials',
                              credKey(config.key, field.key),
                              e.target.value
                            )}
                            style={{
                              width: '100%',
                              padding: '0.5rem 0.75rem',
                              borderRadius: 'calc(var(--radius) * 1.5)',
                              border: '1px solid hsl(var(--border))',
                              backgroundColor: 'hsl(var(--background))',
                              fontSize: 'var(--font-size-sm)'
                            }}
                          />
                        )}
                        {config.key === 'stripe' && field.key === 'secret_key' && (
                          <p style={{ fontSize: 'var(--font-size-xs)', color: 'hsl(var(--muted-foreground))', marginTop: '0.25rem' }}>
                            {stripeTab === 'live'
                              ? t('admin.integrations.stripe.secretKeyHintLive', 'Starts with sk_live_ or rk_live_')
                              : t('admin.integrations.stripe.secretKeyHintTest', 'Starts with sk_test_ or rk_test_')}
                          </p>
                        )}
                        {config.key === 'stripe' && stripeErrors[credKey(config.key, field.key)] && (
                          <p role="alert" style={{ fontSize: 'var(--font-size-xs)', color: 'hsl(var(--destructive))', marginTop: '0.25rem' }}>
                            {stripeErrors[credKey(config.key, field.key)]}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                </div>

                {/* Settings Section */}
                {config.settings && config.settings.length > 0 && (
                  <div style={{
                    paddingTop: '1.5rem',
                    borderTop: '1px solid hsl(var(--border))',
                    marginBottom: '1.5rem'
                  }}>
                    <h3 style={{
                      fontSize: 'var(--font-size-sm)',
                      fontWeight: '600',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.5rem',
                      marginBottom: '1rem'
                    }}>
                      <Settings className="h-4 w-4" />
                      {config.key === 'stripe'
                        ? t('admin.integrations.stripe.bothTabs', 'Both tabs')
                        : t('admin.integrations.settings', 'Integration Settings')}
                    </h3>
                    <div style={{
                      display: 'grid',
                      gridTemplateColumns: isDesktop ? 'repeat(2, 1fr)' : '1fr',
                      gap: '1rem'
                    }}>
                      {config.settings.map(setting => (
                        <div key={setting.key}>
                          {setting.type === 'toggle' ? (
                            <div style={{
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between'
                            }}>
                              <label style={{
                                fontSize: 'var(--font-size-sm)',
                                fontWeight: '500'
                              }}>
                                {setting.label}
                              </label>
                              <button
                                onClick={() => updateIntegrationField(
                                  config.key,
                                  'settings',
                                  setting.key,
                                  !integration?.settings?.[setting.key]
                                )}
                                style={{
                                  width: '44px',
                                  height: '24px',
                                  borderRadius: '9999px',
                                  backgroundColor: integration?.settings?.[setting.key]
                                    ? 'hsl(var(--primary))'
                                    : 'hsl(var(--muted))',
                                  border: 'none',
                                  cursor: 'pointer',
                                  position: 'relative',
                                  transition: 'background-color 0.2s'
                                }}
                              >
                                <div style={{
                                  width: '20px',
                                  height: '20px',
                                  borderRadius: '50%',
                                  backgroundColor: 'white',
                                  position: 'absolute',
                                  top: '2px',
                                  transition: 'transform 0.2s',
                                  transform: integration?.settings?.[setting.key]
                                    ? (isRtl ? 'translateX(-20px)' : 'translateX(20px)')
                                    : 'translateX(2px)'
                                }} />
                              </button>
                            </div>
                          ) : setting.type === 'select' ? (
                            <div>
                              <label style={{
                                display: 'block',
                                fontSize: 'var(--font-size-sm)',
                                fontWeight: '500',
                                marginBottom: '0.25rem'
                              }}>
                                {setting.label}
                              </label>
                              <select
                                value={integration?.settings?.[setting.key] || ''}
                                onChange={(e) => updateIntegrationField(
                                  config.key,
                                  'settings',
                                  setting.key,
                                  e.target.value
                                )}
                                style={{
                                  width: '100%',
                                  padding: '0.5rem 0.75rem',
                                  borderRadius: 'calc(var(--radius) * 1.5)',
                                  border: '1px solid hsl(var(--border))',
                                  backgroundColor: 'hsl(var(--background))',
                                  fontSize: 'var(--font-size-sm)',
                                  cursor: 'pointer'
                                }}
                              >
                                <option value="">{t('admin.integrations.select', 'Select')} {setting.label}</option>
                                {setting.options?.map(option => (
                                  <option key={option.value} value={option.value}>
                                    {option.label}
                                  </option>
                                ))}
                              </select>
                            </div>
                          ) : (
                            <div>
                              <label style={{
                                display: 'block',
                                fontSize: 'var(--font-size-sm)',
                                fontWeight: '500',
                                marginBottom: '0.25rem'
                              }}>
                                {setting.label}
                              </label>
                              <input
                                type="text"
                                placeholder={setting.placeholder}
                                value={integration?.settings?.[setting.key] || ''}
                                onChange={(e) => updateIntegrationField(
                                  config.key,
                                  'settings',
                                  setting.key,
                                  e.target.value
                                )}
                                style={{
                                  width: '100%',
                                  padding: '0.5rem 0.75rem',
                                  borderRadius: 'calc(var(--radius) * 1.5)',
                                  border: '1px solid hsl(var(--border))',
                                  backgroundColor: 'hsl(var(--background))',
                                  fontSize: 'var(--font-size-sm)'
                                }}
                              />
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Webhook URL Section */}
                {['stripe', 'zoom', 'docusign'].includes(config.key) && (
                  <div style={{
                    paddingTop: '1.5rem',
                    borderTop: '1px solid hsl(var(--border))',
                    marginBottom: '1.5rem'
                  }}>
                    <h3 style={{
                      fontSize: 'var(--font-size-sm)',
                      fontWeight: '600',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.5rem',
                      marginBottom: '0.5rem'
                    }}>
                      <Globe className="h-4 w-4" />
                      {config.key !== 'stripe'
                        ? t('admin.integrations.webhookUrl', 'Webhook URL')
                        : stripeTab === 'live'
                          ? t('admin.integrations.stripe.webhookLive', 'Webhook URL for Stripe (live mode)')
                          : t('admin.integrations.stripe.webhookTest', 'Webhook URL for Stripe (test mode)')}
                    </h3>
                    <p style={{
                      fontSize: 'var(--font-size-xs)',
                      color: 'hsl(var(--muted-foreground))',
                      marginBottom: '0.5rem'
                    }}>
                      {t('admin.integrations.webhookDescription', `Configure this URL in your ${config.name} webhook settings`)}
                    </p>
                    <div style={{
                      display: 'flex',
                      flexDirection: isMobile ? 'column' : 'row',
                      gap: '0.5rem'
                    }}>
                      <input
                        type="text"
                        value={webhookUrl}
                        readOnly
                        style={{
                          flex: 1,
                          padding: '0.5rem 0.75rem',
                          borderRadius: 'calc(var(--radius) * 1.5)',
                          border: '1px solid hsl(var(--border))',
                          backgroundColor: 'hsl(var(--muted))',
                          fontSize: isMobile ? '0.75rem' : 'var(--font-size-sm)',
                          fontFamily: 'monospace',
                          width: isMobile ? '100%' : 'auto',
                          minWidth: 0,
                          overflow: 'hidden',
                          textOverflow: 'ellipsis'
                        }}
                      />
                      <button
                        onClick={() => {
                          navigator.clipboard.writeText(
                            webhookUrl
                          );
                          toast.success(t('admin.integrations.copied', 'Webhook URL copied to clipboard'));
                        }}
                        style={{
                          padding: '0.5rem 1rem',
                          borderRadius: 'calc(var(--radius) * 1.5)',
                          border: '1px solid hsl(var(--border))',
                          backgroundColor: 'hsl(var(--background))',
                          cursor: 'pointer',
                          fontSize: 'var(--font-size-sm)',
                          transition: 'background-color 0.2s',
                          whiteSpace: 'nowrap',
                          width: isMobile ? '100%' : 'auto'
                        }}
                        onMouseEnter={(e) => e.currentTarget.style.backgroundColor = 'hsl(var(--accent))'}
                        onMouseLeave={(e) => e.currentTarget.style.backgroundColor = 'hsl(var(--background))'}
                      >
                        {t('admin.integrations.copy', 'Copy')}
                      </button>
                    </div>
                  </div>
                )}

                {/* Action Buttons */}
                <div style={{
                  display: 'flex',
                  flexDirection: isMobile ? 'column' : 'row',
                  justifyContent: 'flex-end',
                  gap: '0.5rem',
                  paddingTop: '1.5rem',
                  borderTop: '1px solid hsl(var(--border))'
                }}>
                  <button
                    onClick={() => handleTest(config.key)}
                    disabled={!hasRequiredCredentials || testing === config.key}
                    style={{
                      padding: '0.5rem 1rem',
                      borderRadius: 'calc(var(--radius) * 1.5)',
                      border: '1px solid hsl(var(--border))',
                      backgroundColor: 'hsl(var(--background))',
                      cursor: !hasRequiredCredentials || testing === config.key ? 'not-allowed' : 'pointer',
                      opacity: !hasRequiredCredentials || testing === config.key ? 0.5 : 1,
                      fontSize: 'var(--font-size-sm)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '0.5rem',
                      transition: 'background-color 0.2s',
                      width: isMobile ? '100%' : 'auto'
                    }}
                    onMouseEnter={(e) => {
                      if (hasRequiredCredentials && testing !== config.key) {
                        e.currentTarget.style.backgroundColor = 'hsl(var(--accent))';
                      }
                    }}
                    onMouseLeave={(e) => e.currentTarget.style.backgroundColor = 'hsl(var(--background))'}
                  >
                    {testing === config.key ? (
                      <><Loader2 className="h-4 w-4 animate-spin" /> {t('admin.integrations.testing', 'Testing...')}</>
                    ) : (
                      <><TestTube className="h-4 w-4" /> {t('admin.integrations.testConnection', 'Test Connection')}</>
                    )}
                  </button>
                  <button
                    onClick={() => handleSave(config.key)}
                    disabled={saving === config.key}
                    style={{
                      padding: '0.5rem 1rem',
                      borderRadius: 'calc(var(--radius) * 1.5)',
                      border: 'none',
                      backgroundColor: 'hsl(var(--primary))',
                      color: 'hsl(var(--primary-foreground))',
                      cursor: saving === config.key ? 'not-allowed' : 'pointer',
                      opacity: saving === config.key ? 0.7 : 1,
                      fontSize: 'var(--font-size-sm)',
                      fontWeight: '500',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '0.5rem',
                      transition: 'opacity 0.2s',
                      width: isMobile ? '100%' : 'auto'
                    }}
                    onMouseEnter={(e) => {
                      if (saving !== config.key) {
                        e.currentTarget.style.opacity = '0.9';
                      }
                    }}
                    onMouseLeave={(e) => {
                      if (saving !== config.key) {
                        e.currentTarget.style.opacity = '1';
                      }
                    }}
                  >
                    {saving === config.key ? (
                      <><Loader2 className="h-4 w-4 animate-spin" /> {t('admin.integrations.saving', 'Saving...')}</>
                    ) : (
                      <><Save className="h-4 w-4" /> {t('admin.integrations.save', 'Save Configuration')}</>
                    )}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
        )}
      </div>
    </AdminLayout>
  );
}