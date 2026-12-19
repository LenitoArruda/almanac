import { zodResolver } from "@hookform/resolvers/zod";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { Link, useLocation, useNavigate } from "react-router";
import { AuthLayout, FormError } from "@/components/auth/auth-layout";
import { PasswordInput } from "@/components/auth/password-input";
import { Button } from "@/components/ui/button";
import { FieldError, Hint, Input, Label } from "@/components/ui/field";
import { signup } from "@/lib/api/auth";
import { ApiError } from "@/lib/api/client";
import {
  PASSWORD_MAX,
  PASSWORD_MIN,
  readAuthState,
  signupSchema,
  type CredentialsValues,
} from "@/lib/auth";

export function SignupPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const routeState = readAuthState(location.state);
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const {
    register,
    handleSubmit,
    setError,
    setFocus,
    formState: { errors },
  } = useForm<CredentialsValues>({
    resolver: zodResolver(signupSchema),
    defaultValues: { email: "", password: "" },
  });

  function applyApiError(error: unknown) {
    if (!(error instanceof ApiError)) {
      setFormError("Something went wrong. Try again.");
      return;
    }
    if (error.status === 409) {
      setError("email", {
        message: "An account with this email already exists.",
      });
      setFocus("email");
      return;
    }
    if (error.status === 400) {
      let mapped = false;
      for (const [path, message] of Object.entries(error.fieldErrors)) {
        if (path === "email" || path === "password") {
          setError(path, { message });
          mapped = true;
        }
      }
      if (!mapped) {
        setFormError(
          error.serverMessage ?? "Some fields are invalid. Check the form.",
        );
      }
      return;
    }
    if (error.status === 429) {
      setFormError(
        error.serverMessage ?? "Too many attempts. Try again later.",
      );
      return;
    }
    setFormError(error.message);
  }

  const onSubmit = handleSubmit(async (values) => {
    if (pending) return;
    setPending(true);
    setFormError(null);
    try {
      await signup(values);
      // Signing up does not sign in: continue on the login page.
      void navigate("/login", {
        replace: true,
        state: { registered: true, from: routeState.from },
      });
    } catch (error) {
      applyApiError(error);
      setPending(false);
    }
  });

  return (
    <AuthLayout
      title="Create an account"
      description="Your agents, documents and runs stay private to your account."
    >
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
            autoComplete="new-password"
            aria-invalid={errors.password ? true : undefined}
            aria-describedby={
              errors.password ? "password-hint password-error" : "password-hint"
            }
            {...register("password")}
          />
          <Hint id="password-hint">
            {PASSWORD_MIN} to {PASSWORD_MAX} characters.
          </Hint>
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
          {pending ? "Creating account…" : "Create account"}
        </Button>
      </form>
      <p className="text-sm text-muted">
        Already have an account?{" "}
        <Link
          to="/login"
          state={{ from: routeState.from }}
          className="text-accent underline underline-offset-4"
        >
          Sign in
        </Link>
      </p>
    </AuthLayout>
  );
}
