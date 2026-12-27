"use client";

import { useActionState, useState } from "react";
import { CircleAlert } from "runeicons-react/icons/CircleAlert";
import { Eye } from "runeicons-react/icons/Eye";
import { EyeOff } from "runeicons-react/icons/EyeOff";
import { signIn } from "./actions";

export function LoginForm({ next }: { next: string }) {
  const [state, action, pending] = useActionState(signIn, { error: "", name: "" });
  const [shown, setShown] = useState(false);
  const invalid = state.error ? true : undefined;
  return (
    <form action={action} className="login-form">
      <input type="hidden" name="next" value={next} />
      <div className="field">
        <label htmlFor="username">Username</label>
        <input
          id="username"
          name="username"
          defaultValue={state.name}
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          autoFocus
          required
          aria-invalid={invalid}
          aria-describedby={state.error ? "login-error" : undefined}
        />
      </div>
      <div className="field">
        <label htmlFor="password">Password</label>
        <span className="with-button">
          <input
            id="password"
            name="password"
            type={shown ? "text" : "password"}
            autoComplete="current-password"
            required
            aria-invalid={invalid}
            aria-describedby={state.error ? "login-error" : undefined}
          />
          <button type="button" onClick={() => setShown(!shown)} aria-label={shown ? "Hide password" : "Show password"}>
            {shown ? <EyeOff size={17} /> : <Eye size={17} />}
          </button>
        </span>
      </div>
      <p id="login-error" className="login-error" role="alert">
        {state.error && !pending && (
          <>
            <CircleAlert size={16} /> {state.error}
          </>
        )}
      </p>
      <button className="button" disabled={pending}>
        {pending ? "Signing in" : "Sign in"}
      </button>
    </form>
  );
}
