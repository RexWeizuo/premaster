import { Feature } from '../../common/features';

const FREE_FEATURES = new Set<string>([]);

const STANDARD_FEATURES = new Set<string>([
  Feature.SSO_CUSTOM,
  Feature.SSO_GOOGLE,
  Feature.MFA,
  Feature.API_KEYS,
  Feature.COMMENT_RESOLUTION,
  Feature.PAGE_PERMISSIONS,
  Feature.AI,
  Feature.CONFLUENCE_IMPORT,
  Feature.DOCX_IMPORT,
  Feature.PDF_IMPORT,
  Feature.ATTACHMENT_INDEXING,
  Feature.SECURITY_SETTINGS,
  Feature.TEMPLATES,
  Feature.VIEWER_COMMENTS,
  Feature.PDF_EXPORT,
]);

const BUSINESS_FEATURES = new Set<string>([
  ...STANDARD_FEATURES,
  Feature.MCP,
  Feature.SCIM,
  Feature.PAGE_VERIFICATION,
  Feature.AUDIT_LOGS,
  Feature.SHARING_CONTROLS,
]);

const ENTERPRISE_FEATURES = new Set<string>([
  ...BUSINESS_FEATURES,
  Feature.RETENTION,
]);

const CLOUD_PLAN_FEATURES: Record<string, Set<string>> = {
  free: FREE_FEATURES,
  standard: STANDARD_FEATURES,
  business: BUSINESS_FEATURES,
  enterprise: ENTERPRISE_FEATURES,
};

export function getFeaturesForCloudPlan(plan?: string): Set<string> {
  return CLOUD_PLAN_FEATURES[plan ?? 'free'] ?? FREE_FEATURES;
}

const EE_LICENSE_FEATURES: Record<string, Set<string>> = {
  business: BUSINESS_FEATURES,
  enterprise: ENTERPRISE_FEATURES,
};

export function getFeaturesForLicenseType(licenseType?: string): Set<string> {
  return EE_LICENSE_FEATURES[licenseType ?? 'business'] ?? BUSINESS_FEATURES;
}
