export const FULL_NAME_RE = /^[A-Z][a-zA-Z\s'.-]{0,59}$/;
export const USERNAME_RE = /^[a-z0-9_]{3,24}$/;
export const INDIAN_PHONE_RE = /^[6-9]\d{9}$/;
export const PASSWORD_LOWER = /[a-z]/;
export const PASSWORD_UPPER = /[A-Z]/;
export const PASSWORD_DIGIT = /\d/;
export const PASSWORD_SYMBOL = /[@$!%*?&#^()\-_+=~`[\]{}|;:'",.<>/?\\]/;

export const capitalizeFullName = (s: string) => s ? s.charAt(0).toUpperCase() + s.slice(1) : '';
export const normalizeUsername = (s: string) => s ? s.toLowerCase().replaceAll(/[^a-z0-9_]/g, '').slice(0, 24) : '';
export const normalizePhone = (s: string) => s ? s.replaceAll(/\D/g, '').slice(0, 10) : '';

export const validateFullName = (s: string): string | null => {
  if (!s?.trim()) return 'Full name is required';
  if (s.length < 2) return 'Full name is too short';
  if (!/^[A-Z]/.test(s)) return 'Must start with a capital letter';
  if (!FULL_NAME_RE.test(s)) return "Only letters, spaces, . or - allowed";
  return null;
};

export const validateUsername = (s: string): string | null => {
  if (!s) return 'Username is required';
  if (s.length < 3) return 'Must be at least 3 characters';
  if (s.length > 24) return 'Must be at most 24 characters';
  if (!USERNAME_RE.test(s)) return 'Only lowercase letters, digits, and underscores';
  return null;
};

export const validateEmail = (s: string): string | null => {
  if (!s) return 'Email is required';
  const parts = s.trim().split('@');
  const [local, domain] = parts;
  const lastDot = domain?.lastIndexOf('.') ?? -1;
  if (parts.length !== 2 || !local || !domain || lastDot <= 0 || lastDot >= domain.length - 2) {
    return 'Enter a valid email address';
  }
  return null;
};

export const validatePhone = (s: string): string | null => {
  if (!s) return 'Phone number is required';
  if (!INDIAN_PHONE_RE.test(s)) return 'Enter a valid 10-digit Indian mobile number';
  return null;
};

export interface PasswordChecks {
  length: boolean;
  lower: boolean;
  upper: boolean;
  digit: boolean;
  symbol: boolean;
}

export const passwordChecks = (p: string): PasswordChecks => ({
  length: (p || '').length >= 8,
  lower: PASSWORD_LOWER.test(p || ''),
  upper: PASSWORD_UPPER.test(p || ''),
  digit: PASSWORD_DIGIT.test(p || ''),
  symbol: PASSWORD_SYMBOL.test(p || ''),
});

export const isPasswordValid = (p: string): boolean => {
  const c = passwordChecks(p);
  return c.length && c.lower && c.upper && c.digit && c.symbol;
};

export interface PasswordStrength {
  level: 'weak' | 'fair' | 'good' | 'strong' | 'excellent';
  met: number;
  label: string;
}

export const passwordStrength = (p: string): PasswordStrength => {
  const c = passwordChecks(p);
  const met = Object.values(c).filter(Boolean).length;
  if (met <= 1) return { level: 'weak', met, label: 'Too weak' };
  if (met <= 2) return { level: 'fair', met, label: 'Fair' };
  if (met <= 3) return { level: 'good', met, label: 'Good' };
  if (met === 4) return { level: 'strong', met, label: 'Strong' };
  return { level: 'excellent', met, label: 'Excellent' };
};

export const maskEmail = (e: string): string => {
  if (!e || !e.includes('@')) return e || '';
  const [name, domain] = e.split('@');
  if (!name) return e;
  return name[0] + '•••@' + domain;
};

export const maskPhone = (p: string): string => {
  if (!p) return '';
  const s = String(p).replaceAll(/\D/g, '');
  if (s.length < 4) return s;
  return '••••••' + s.slice(-4);
};
