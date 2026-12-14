import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { authMiddleware } from "@/lib/auth/middleware";
import {
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  validatePasswordPolicy,
} from "@/lib/auth/password-policy";

const recoveryKeySchema = z.object({
  recoveryKey: z.string().trim().min(8).max(80),
});

const resetPasswordSchema = z.object({
  email: z.string().trim().email().max(120),
  recoveryKey: z.string().trim().min(8).max(80),
  newPassword: z
    .string()
    .min(PASSWORD_MIN_LENGTH)
    .max(PASSWORD_MAX_LENGTH)
    .refine((pw) => validatePasswordPolicy(pw) === null),
});

export const getMyRecoveryKeyStatus = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    const { getMyRecoveryKeyStatusServer } = await import("./recovery.server");
    return getMyRecoveryKeyStatusServer(context.userId);
  });

export const issueMyRecoveryKey = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    const { issueMyRecoveryKeyServer } = await import("./recovery.server");
    return issueMyRecoveryKeyServer(context.userId);
  });

export const findEmailWithRecoveryKey = createServerFn({ method: "POST" })
  .inputValidator(recoveryKeySchema)
  .handler(async ({ data }) => {
    const { findEmailWithRecoveryKeyServer } = await import("./recovery.server");
    return findEmailWithRecoveryKeyServer(data.recoveryKey);
  });

export const resetPasswordWithRecoveryKey = createServerFn({ method: "POST" })
  .inputValidator(resetPasswordSchema)
  .handler(async ({ data }) => {
    const { resetPasswordWithRecoveryKeyServer } = await import("./recovery.server");
    return resetPasswordWithRecoveryKeyServer(
      data.email,
      data.recoveryKey,
      data.newPassword,
    );
  });
