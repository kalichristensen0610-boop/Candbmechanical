"use client";

import type { FormEvent, ReactNode } from "react";
import { useEffect, useState } from "react";
import { services } from "@/lib/data";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

type Status = "idle" | "sending" | "success" | "error";

export function ContactForm() {
  const [status, setStatus] = useState<Status>("idle");

  const [token, setToken] = useState("");
  const [ready, setReady] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");

  async function refreshToken() {
    setReady(false);
    setToken("");
    const response = await fetch("/api/estimate-token", { cache: "no-store" });
    if (!response.ok) throw new Error("Unable to prepare the form. Please try again or call us.");
    const data = await response.json();
    setToken(data.token);
    // Match the server minimum age without delaying a completed submission.
    window.setTimeout(() => setReady(true), 1600);
  }

  useEffect(() => {
    refreshToken().catch(() => {
      setErrorMessage("Unable to prepare the form. Please reload or call us.");
      setStatus("error");
    });
  }, []);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!ready || status === "sending") return;
    setStatus("sending");

    const form = event.currentTarget;
    const formData = new FormData(form);
    formData.set("estimateToken", token);

    try {
      const response = await fetch("/contact.php", { method: "POST", body: formData });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Unable to send your request. Please try again or call us.");
      form.reset();
      setStatus("success");
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Unable to send your request. Please call us.");
      setStatus("error");
    } finally {
      refreshToken().catch(() => setReady(false));
    }
  }

  return (
    <form onSubmit={handleSubmit} className="grid gap-5 rounded-lg border border-zinc-200 bg-zinc-50 p-5 shadow-sm sm:p-6">
      <div aria-hidden="true" style={{ position: "absolute", left: "-10000px", width: 1, height: 1, overflow: "hidden" }}>
        <label>Leave this field empty<input name="website" tabIndex={-1} autoComplete="off" /></label>
      </div>
      <div className="grid gap-5 md:grid-cols-2">
        <Field label="Name">
          <Input name="name" autoComplete="name" placeholder="Your name" required />
        </Field>
        <Field label="Phone">
          <Input name="phone" autoComplete="tel" placeholder="Best phone number" required />
        </Field>
      </div>
      <div className="grid gap-5 md:grid-cols-2">
        <Field label="Email">
          <Input name="email" type="email" autoComplete="email" placeholder="Email address" required />
        </Field>
        <Field label="Location">
          <Input name="location" autoComplete="street-address" placeholder="Project city or address" required />
        </Field>
      </div>
      <Field label="Service needed">
        <select name="service" required className="flex h-12 w-full rounded-md border border-input bg-background px-4 py-2 text-base ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          {services.map((service) => (
            <option key={service.slug}>{service.title}</option>
          ))}
        </select>
      </Field>
      <Field label="Project details">
        <Textarea name="message" placeholder="Tell us what you need, fuel type, timeline, and any inspection notes." required />
      </Field>
      <Button type="submit" variant="dark" size="lg" disabled={!ready || status === "sending"}>
        {status === "sending" ? "Sending..." : !ready ? "Preparing form..." : "Request an Estimate"}
      </Button>
      {status === "success" ? (
        <p className="rounded-md border border-green-200 bg-green-50 p-4 font-bold text-green-800">
          Thank you! Your request has been sent. A member of the C&amp;B team will contact you shortly.
        </p>
      ) : null}
      {status === "error" ? (
        <p className="rounded-md border border-red-200 bg-red-50 p-4 font-bold text-red-800">
          {errorMessage}
        </p>
      ) : null}
    </form>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="grid gap-2 text-sm font-black uppercase tracking-wide text-zinc-800">
      {label}
      {children}
    </label>
  );
}
