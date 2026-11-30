import type { Metadata } from "next";
import { LegalPage } from "@/components/LegalPage";
import { APP_NAME, CONTACT_EMAIL } from "@/lib/appInfo";

export const metadata: Metadata = { title: `Terms of service · ${APP_NAME}` };

const UPDATED = "the date you publish this";

/** A starting point, not legal advice: replace it with terms that fit your product, and have them reviewed. */
export default function TermsPage() {
  return (
    <LegalPage title="Terms of service" updated={UPDATED}>
      <p>
        These terms apply when you use {APP_NAME}. By signing in, you agree to them on behalf of yourself and the organization you use {APP_NAME} for.
      </p>

      <h2>Your account</h2>
      <p>Keep your sign-in details safe. You are responsible for what happens under your account and for who you invite to your organization.</p>

      <h2>Acceptable use</h2>
      <p>Use {APP_NAME} lawfully. Do not misuse it, try to break or overload it, or use it to harm others. Follow the rules of the services you connect to it.</p>

      <h2>Your data</h2>
      <p>You own the content you put into {APP_NAME}. You let us store and process it only to provide the service.</p>

      <h2>Plans and payment</h2>
      <p>Paid plans are described on the Billing page. Fees are charged in advance for the period shown and are not refunded for unused time unless required by law.</p>

      <h2>Availability</h2>
      <p>We work to keep {APP_NAME} running reliably but cannot promise it will always be available or error-free. We may change or suspend the service, with notice where we can.</p>

      <h2>Ending</h2>
      <p>You can stop using {APP_NAME} at any time and ask us to delete your organization&apos;s data. We may suspend access that breaks these terms.</p>

      <h2>Contact</h2>
      <p>
        Questions: <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.
      </p>
    </LegalPage>
  );
}
