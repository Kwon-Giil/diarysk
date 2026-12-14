export const PASSWORD_MIN_LENGTH = 10;
export const PASSWORD_MAX_LENGTH = 128;

export const PASSWORD_POLICY_HINT = "영문·숫자·특수문자 조합 10자 이상";
export const PASSWORD_POLICY_ERROR =
  "비밀번호는 영문, 숫자, 특수문자를 각각 1개 이상 포함해 10자 이상이어야 합니다.";

export function validatePasswordPolicy(password: string): string | null {
  if (
    typeof password !== "string" ||
    password.length < PASSWORD_MIN_LENGTH ||
    password.length > PASSWORD_MAX_LENGTH
  ) {
    return PASSWORD_POLICY_ERROR;
  }
  const hasLetter = /[A-Za-z]/.test(password);
  const hasDigit = /\d/.test(password);
  const hasSpecial = /[^A-Za-z0-9\s]/.test(password);
  if (!hasLetter || !hasDigit || !hasSpecial) {
    return PASSWORD_POLICY_ERROR;
  }
  return null;
}
