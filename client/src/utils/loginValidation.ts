export interface LoginValidationErrors {
  email?: string;
  password?: string;
}

export interface LoginValidationResult {
  isValid: boolean;
  errors: LoginValidationErrors;
}

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function validateEmail(email: string): string | undefined {
  const trimmed = email.trim();
  if (!trimmed) {
    return 'Email address is required.';
  }
  if (!EMAIL_REGEX.test(trimmed)) {
    return 'Please enter a valid email address.';
  }
  return undefined;
}

export function validatePassword(password: string): string | undefined {
  if (!password || !password.trim()) {
    return 'Password is required.';
  }
  return undefined;
}

export function validateLoginForm(
  email: string,
  password: string
): LoginValidationResult {
  const errors: LoginValidationErrors = {};

  const emailError = validateEmail(email);
  if (emailError) {
    errors.email = emailError;
  }

  const passwordError = validatePassword(password);
  if (passwordError) {
    errors.password = passwordError;
  }

  return {
    isValid: Object.keys(errors).length === 0,
    errors,
  };
}
