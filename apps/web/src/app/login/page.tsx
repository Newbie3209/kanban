"use client";

import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import { api, ApiError } from "@/lib/api";

export default function LoginPage() {
  const router = useRouter();
  const [mode, setMode] = useState<"login" | "register">("login");
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      if (mode === "login") {
        await api("/auth/login", { method: "POST", body: { email, password } });
      } else {
        await api("/auth/register", { method: "POST", body: { email, name, password } });
      }
      router.push("/");
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) setError("Wrong email or password");
      else if (err instanceof ApiError && err.status === 409) setError("That email is already registered");
      else if (err instanceof ApiError && err.status === 400) setError("Check your input (password needs 8+ characters)");
      else setError("Something went wrong. Is the API running?");
    }
  }

  return (
    <form className="auth" onSubmit={submit}>
      <h1>{mode === "login" ? "Log in" : "Create account"}</h1>
      {error && <div className="error">{error}</div>}
      <input placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} />
      {mode === "register" && (
        <input placeholder="Name" value={name} onChange={(e) => setName(e.target.value)} />
      )}
      <input type="password" placeholder="Password" value={password} onChange={(e) => setPassword(e.target.value)} />
      <button type="submit">{mode === "login" ? "Log in" : "Register"}</button>
      <button type="button" className="link" onClick={() => setMode(mode === "login" ? "register" : "login")}>
        {mode === "login" ? "Need an account? Register" : "Have an account? Log in"}
      </button>
    </form>
  );
}