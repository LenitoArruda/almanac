import { zodResolver } from "@hookform/resolvers/zod";
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { Link, useLocation } from "react-router";
import { toast } from "sonner";
import { useAuth } from "@/components/auth/auth-context";
import { AuthLayout, FormError, Notice } from "@/components/auth/auth-layout";
import { PasswordInput } from "@/components/auth/password-input";
import { Button } from "@/components/ui/button";
import { FieldError, Input, Label } from "@/components/ui/field";
import { login } from "@/lib/api/auth";
import { ApiError } from "@/lib/api/client";
import {
  loginSchema,
  readAuthState,
  SESSION_EXPIRED_NOTICE,
  SIGNUP_DONE_NOTICE,
  type CredentialsValues,
} from "@/lib/auth";

/** Never says which part was wrong, and never echoes the server's reason for a 401. */
const INVALID_CREDENTIALS = "Invalid email or password.";

function loginErrorMessage(error: unknown): string {
  if (!(error instanceof ApiError)) return "Something went wrong. Try again.";
  if (error.status === 401) return INVALID_CREDENTIALS;
  if (error.status === 429) {
    return error.serverMessage ?? "Too many attempts. Try again later.";
  }
  return error.message;
}

export function LoginPage() {
  const { startSession } = useAuth();
  const location = useLocation();
  const routeState = readAuthState(location.state);
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<CredentialsValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: "", password: "" },
  });

  useEffect(() => {
    // A failed request that ended the session may have raised its own toast.
    if (routeState.expired) toast.dismiss();
  }, [routeState.expired]);

  const onSubmit = handleSubmit(async (values) => {
    if (pending) return;
    setPending(true);
    setFormError(null);
    try {
      const user = await login(values);
      // GuestOnly sees the session and sends the user where they were going.
      startSession(user);
    } catch (error) {
      setFormError(loginErrorMessage(error));
      setPending(false);
    }
  });

  return (
    <AuthLayout
      title="Sign in"
      description="Sign in to your Almanac account to manage your agents."
    >
      {routeState.expired ? <Notice>{SESSION_EXPIRED_NOTICE}</Notice> : null}
      {routeState.registered ? <Notice>{SIGNUP_DONE_NOTICE}</Notice> : null}
      <form onSubmit={onSubmit} noValidate className="space-y-6">
        <FormError>{formError}</FormError>
        <div className="space-y-1.5">
          <Label htmlFor="email">Email</Label>
          <Input
            id="email"
            type="email"
            autoComplete="username"
            aria-invalid={errors.email ? true : undefined}
            aria-describedby={errors.email ? "email-error" : undefined}
            {...register("email")}
          />
          <FieldError id="email-error">{errors.email?.message}</FieldError>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="password">Password</Label>
          <PasswordInput
            id="password"
            autoComplete="current-password"
            aria-invalid={errors.password ? true : undefined}
            aria-describedby={errors.password ? "password-error" : undefined}
            {...register("password")}
          />
          <FieldError id="password-error">
            {errors.password?.message}
          </FieldError>
        </div>
        <Button
          type="submit"
          variant="primary"
          className="w-full"
          disabled={pending}
        >
          {pending ? "Signing in…" : "Sign in"}
        </Button>
      </form>
      <p className="text-sm text-muted">
        New to Almanac?{" "}
        <Link
          to="/signup"
          state={{ from: routeState.from }}
          className="text-accent underline underline-offset-4"
        >
          Create an account
        </Link>
      </p>
    </AuthLayout>
  );
}
