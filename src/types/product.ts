/**
 * Product Types
 *
 * Products are the billing layer that sits above content (programs/courses).
 * All pricing, payment configuration, and enrollment requirements are defined here.
 */

// =====================================================
// Enums & Base Types
// =====================================================

export type ProductType =
  | 'program'      // Links to a program
  | 'course'       // Links to a standalone course
  | 'lecture'      // Individual lecture
  | 'workshop'     // Workshop session
  | 'webinar'      // Webinar session
  | 'session'      // Single session
  | 'session_pack' // Pack of multiple sessions
  | 'bundle'       // Bundle of multiple courses
  | 'custom';      // Custom product type

export type PaymentModel =
  | 'free'              // No payment required
  | 'one_time'          // Single payment
  | 'deposit_then_plan' // Deposit + installments
  | 'subscription'      // Recurring subscription
  | 'per_session'       // Pay as you go: card saved, each held session charged
  | 'external';         // Paid outside the portal (e.g. Keap): no price, nothing collected here

export type PaymentFrequency =
  | 'weekly'
  | 'biweekly'
  | 'monthly'
  | 'custom';

export type DepositType =
  | 'percentage' // Percentage of total price
  | 'fixed'      // Fixed amount
  | 'none';      // No deposit

export type SubscriptionInterval =
  | 'weekly'
  | 'monthly'
  | 'quarterly'
  | 'annually';

// =====================================================
// Payment Plan Configuration
// =====================================================

/**
 * Payment Plan Configuration (stored as JSONB in database)
 * Different fields are used based on payment_model:
 *
 * - one_time: {} (empty)
 * - deposit_then_plan: installments, frequency, deposit settings
 * - subscription: subscription_interval, trial_days
 * - per_session: session_amount
 * - free: {} (empty)
 */
export interface PaymentPlanConfig {
  // Installment configuration (for deposit_then_plan)
  installments?: number;
  frequency?: PaymentFrequency;
  custom_frequency_days?: number; // Used when frequency = 'custom'

  // Deposit configuration (for deposit_then_plan)
  deposit_type?: DepositType;
  deposit_amount?: number;        // Used when deposit_type = 'fixed'
  deposit_percentage?: number;    // Used when deposit_type = 'percentage'

  // Subscription configuration (for subscription)
  subscription_interval?: SubscriptionInterval;
  trial_days?: number;

  // Price per session (for per_session); the product total is sessions × this.
  session_amount?: number;
}

// =====================================================
// Main Product Interface
// =====================================================

export interface Product {
  // Core fields
  id: string;
  tenant_id: string;

  // Product type & content
  type: ProductType;
  title: string;
  description?: string;

  // Content references
  program_id?: string;         // If type = 'program'
  course_id?: string;          // If type = 'course'
  contains_courses?: string[]; // If type = 'bundle' - array of course IDs
  session_count?: number;      // If type = 'session_pack' - number of sessions
  session_duration_minutes?: number | null; // Session packs: minutes per session

  // DocuSign integration
  requires_signature: boolean;
  signature_template_id?: string;

  // Product benefits & access
  completion_benefit?: string;        // What users receive upon completion (e.g., "Certificate", "Digital Badge")
  completion_description?: string;    // Description of when/how they receive it (e.g., "Upon completion", "After finishing all modules")
  access_duration?: string;           // How long users have access (e.g., "Lifetime access", "1 year")
  access_description?: string;        // Description of access terms (e.g., "Learn at your own pace", "Full access to all materials")

  // Payment configuration
  payment_model: PaymentModel;
  price?: number;           // NULL if payment_model = 'free' or 'external'
  currency?: string;        // e.g., 'USD', 'ILS', 'EUR'
  payment_plan: PaymentPlanConfig;
  payment_start_date?: string;  // Default start date for payment schedules (works for all payment models)

  // Discounts: a sale price until a date (sale_ends_at = last day), and coupon codes
  sale_price?: number | null;
  sale_ends_at?: string | null;
  sale_label?: string | null;
  allow_coupons?: boolean;

  // Payment plan selection (for products using payment plan templates)
  default_payment_plan_id?: string;         // Default/recommended payment plan
  alternative_payment_plan_ids?: string[];  // Additional payment plan options
  allow_plan_selection?: boolean;           // Allow users to choose plan at checkout

  // CRM tag-on-purchase — slugs reference IParentingSchool's `crm_tags`
  // taxonomy. When the buyer completes enrollment, these get applied to
  // their CRM contact via the cross-repo apply-tags endpoint.
  crm_tag_slugs?: string[];

  // Email template configuration
  enrollment_invitation_template_key?: string;    // Template for enrollment invitations
  enrollment_confirmation_template_key?: string;  // Template for enrollment confirmations
  enrollment_reminder_template_key?: string;      // Template for enrollment reminders

  // Status & metadata
  is_active: boolean;
  metadata?: Record<string, any>;

  // Timestamps
  created_at: string;
  updated_at: string;

  // Joined/computed data (populated when querying with joins)
  program?: {
    id: string;
    name: string;
    description?: string;
    image_url?: string;
  };
  course?: {
    id: string;
    title: string;
    description?: string;
    image_url?: string;
  };
  bundle_courses?: Array<{
    id: string;
    title: string;
    description?: string;
    image_url?: string;
  }>;
}

// =====================================================
// Form Data Types (for creation/editing)
// =====================================================

export interface ProductFormData {
  type: ProductType;
  title: string;
  description?: string;

  // Content selection
  program_id?: string;
  course_id?: string;
  contains_courses?: string[];
  session_count?: number;
  session_duration_minutes?: number | null;

  // DocuSign
  requires_signature: boolean;
  signature_template_id?: string;

  // Product benefits & access
  completion_benefit?: string;
  completion_description?: string;
  access_duration?: string;
  access_description?: string;

  // Payment
  payment_model: PaymentModel;
  price?: number;
  currency?: string;
  payment_plan: PaymentPlanConfig;
  payment_start_date?: string;  // Default start date for payment schedules

  // Discounts: a sale price until a date, and coupon codes
  sale_price?: number | null;
  sale_ends_at?: string | null;
  sale_label?: string | null;
  allow_coupons?: boolean;

  // Payment plan selection
  default_payment_plan_id?: string;
  alternative_payment_plan_ids?: string[];
  allow_plan_selection?: boolean;

  // CRM tags applied to the buyer's contact on enrollment
  crm_tag_slugs?: string[];

  // Email template configuration
  enrollment_invitation_template_key?: string;
  enrollment_confirmation_template_key?: string;
  enrollment_reminder_template_key?: string;

  // Status
  is_active: boolean;
  metadata?: Record<string, any>;
}

// =====================================================
// Helper Types
// =====================================================

/**
 * Product summary for display in lists
 */
export interface ProductSummary {
  id: string;
  type: ProductType;
  title: string;
  payment_model: PaymentModel;
  price?: number;
  currency?: string;
  is_active: boolean;
  requires_signature: boolean;
  content_name?: string; // Name of linked program/course
}

/**
 * Calculated pricing breakdown
 */
export interface PricingBreakdown {
  total_price: number;
  currency: string;

  // For deposit_then_plan
  deposit_amount?: number;
  installment_amount?: number;
  installment_count?: number;
  frequency?: PaymentFrequency;

  // For subscription
  subscription_amount?: number;
  subscription_interval?: SubscriptionInterval;
  trial_days?: number;

  // Price per session (for per_session); the product total is sessions × this.
  session_amount?: number;
}

// =====================================================
// Validation Types
// =====================================================

export interface ProductValidation {
  isValid: boolean;
  errors: {
    field: string;
    message: string;
  }[];
}

// =====================================================
// Filter/Query Types
// =====================================================

export interface ProductFilters {
  type?: ProductType;
  payment_model?: PaymentModel;
  is_active?: boolean;
  requires_signature?: boolean;
  search?: string;
}

export interface ProductQueryResult {
  products: Product[];
  total: number;
  page: number;
  pageSize: number;
}
