"use client";

import type { ReactNode } from "react";
import { services } from "@/lib/data";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

export function ContactForm() {
  return (
    <form action="https://formsubmit.co/info@christensenandcoagency.com" method="POST" className="grid gap-5 rounded-lg border border-zinc-200 bg-zinc-50 p-5 shadow-sm sm:p-6">
      <input type="hidden" name="_cc" value="Gary@CandBMechanical.com" />
      <input type="hidden" name="_subject" value="New C&B Mechanical estimate request" />
      <input type="hidden" name="_template" value="table" />
      <input type="hidden" name="_captcha" value="true" />
      <div aria-hidden="true" style={{ position: "absolute", left: "-10000px", width: 1, height: 1, overflow: "hidden" }}>
        <label>Leave this field empty<input name="_honey" tabIndex={-1} autoComplete="off" /></label>
      </div>
      <div className="grid gap-5 md:grid-cols-2">
        <Field label="Name">
          <Input name="name" autoComplete="name" placeholder="Your name" required />
        </Field>
        <Field label="Phone">
          <Input name="phone" type="tel" autoComplete="tel" placeholder="Best phone number" required />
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
      <Button type="submit" variant="dark" size="lg">
        Request an Estimate
      </Button>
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
