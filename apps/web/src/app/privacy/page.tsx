import type { Metadata } from "next";
import { LegalPage } from "@/components/LegalPage";
import { APP_NAME, CONTACT_EMAIL } from "@/lib/appInfo";

export const metadata: Metadata = { title: `Privacy policy · ${APP_NAME}` };

const UPDATED = "the date you publish this";

/**
 * A starting point, not legal advice: replace it with a policy that matches what your product really does, and have
 * it reviewed. The sections below describe what this starter itself handles.
 */
export default function PrivacyPage() {
  return (
    <LegalPage title="Privacy policy" updated={UPDATED}>
      <p>
        {APP_NAME} is a service for teams. This policy explains what information {APP_NAME} handles, why, and the choices you have.
      </p>

      <h2>What we collect</h2>
      <ul>
        <li>
          <b>Your account.</b> Your email address and, if you sign in with Google, your name and profile picture, so we can sign you in and show who is on a team.
        </li>
        <li>
          <b>Your workspace data.</b> The organizations, projects, team members and settings you and your team add.
        </li>
        <li>
          <b>Connected accounts.</b> Keys for the AI providers you connect. They are encrypted when stored and are never shown again after you save them.
        </li>
        <li>
          <b>Billing.</b> Your plan and payment status. Card and bank details are handled by the payment provider, not stored by us.
        </li>
        <li>
          <b>Alerts.</b> If you turn on phone or browser alerts, an address your browser gives us so we can send them. You can turn them off at any time.
        </li>
      </ul>

      <h2>How we use it</h2>
      <p>Only to provide and secure the service, send the emails and alerts you ask for, and handle billing.</p>

      <h2>Who we share it with</h2>
      <p>
        We do not sell personal information. We share it only with the providers that run {APP_NAME} for you: our database and hosting providers, the payment
        provider, and the AI providers you choose to connect, to the extent needed to do their job.
      </p>

      <h2>Keeping and deleting data</h2>
      <p>Workspace data is kept while your organization uses {APP_NAME}. You can ask us to delete your organization&apos;s data at any time.</p>

      <h2>Contact</h2>
      <p>
        Questions or requests: <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.
      </p>
    </LegalPage>
  );
}
