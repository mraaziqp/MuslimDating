import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { CURRENT_TERMS_VERSION } from "../lib/constants";

/**
 * DRAFT legal copy. It has not been reviewed by a lawyer or an Islamic adviser and
 * contains placeholders in [square brackets] for the owner to complete. The banner
 * says so on screen; remove it only once the text has been approved.
 */
function LegalLayout({ title, children }: { title: string; children: ReactNode }) {
  return (
    <article className="mx-auto max-w-3xl px-4 py-8 sm:py-12">
      <div role="note" className="mb-6 rounded-2xl border border-gold-200 bg-gold-50 px-4 py-3 text-sm text-gold-700">
        Draft (version {CURRENT_TERMS_VERSION}), pending legal review. Wording may change before public launch.
      </div>
      <h1 className="font-display text-3xl font-semibold text-brand-900 sm:text-4xl">{title}</h1>
      <div className="mt-6 space-y-6 text-[15px] leading-relaxed text-slate-700 [&_h2]:mt-8 [&_h2]:text-lg [&_h2]:font-semibold [&_h2]:text-slate-900 [&_li]:ml-5 [&_li]:list-disc [&_ul]:space-y-1.5">
        {children}
      </div>
    </article>
  );
}

export function PrivacyPage() {
  return (
    <LegalLayout title="Privacy Notice">
      <p>
        NikahPath helps Muslims look for a spouse with the involvement of their family. To do that we need some
        personal information, some of it sensitive. This notice explains what we collect, why, who can see it and the
        rights you have under South Africa's Protection of Personal Information Act (POPIA) and similar laws.
      </p>

      <h2>Who is responsible</h2>
      <p>
        The responsible party is [legal name of the operating entity], [registered address]. Our Information Officer
        can be reached at [privacy contact email].
      </p>

      <h2>What we collect</h2>
      <ul>
        <li>Account details: email address, optional username and phone number, and a securely hashed password (or your Google sign-in).</li>
        <li>Profile details you choose to give: name, age, gender, location, profession, education, height, nationality, languages, marital status, prayer frequency, dietary habits, a short bio and one photo.</li>
        <li>Family links you create with a wali or mahram, connection requests and their approvals, and the messages you send.</li>
        <li>Private lists: profiles you save (with optional notes), pass on or block. The other member is never told.</li>
        <li>Security records: sign-in activity, reports you make or that are made about you (including a copy of any message that was reported), appeals and help requests, and an audit log of important account actions.</li>
      </ul>

      <h2>Sensitive information</h2>
      <p>
        Some details, such as prayer frequency and dietary habits, may reveal your religious beliefs. POPIA treats
        this as special personal information. We only process it because you choose to provide it and consent to its
        use for matchmaking. Every such field is optional and can be hidden from other members. Hidden fields are
        never shown, searched or used to filter results.
      </p>

      <h2>Who can see what</h2>
      <ul>
        <li>Other seekers see only the profile fields you have not hidden, and a blurred thumbnail instead of your photo until you both consent in an active chat.</li>
        <li>Your linked wali sees the requests that need their approval and the profiles involved. Your mahram can read and post in the family lounge of a chat they chaperone, but not in the private room between the two of you.</li>
        <li>Administrators can see account records and conversations to keep members safe. Every time an administrator opens a conversation, it is recorded in a log that cannot be edited.</li>
      </ul>

      <h2>Notifications</h2>
      <p>
        We show notifications in the app about requests, approvals and your chats. We also email you when something
        needs your attention; these emails never include names or message content. You can turn emails off under
        Account &amp; privacy. Notifications are deleted after 60 days once read, and after 180 days in any case.
      </p>

      <h2>Service providers</h2>
      <p>
        We use operators who process information on our behalf under contract: Vercel (hosting), Neon (database,
        hosted in [region, e.g. the United Kingdom]), Google Firebase (Google sign-in) and [email provider] (account
        and notification emails). Where information is stored outside South Africa, we rely on [the transfer basis under section 72
        of POPIA, to be confirmed].
      </p>

      <h2>How long we keep it</h2>
      <p>
        We keep your information while your account is open. When you delete your account, we remove your profile,
        photo, messages, saved profiles, blocks and family links straight away. We keep the safety reports and the
        security log, which hold no profile details, for [retention period] to protect other members and meet our
        legal obligations.
      </p>

      <h2>Your rights</h2>
      <ul>
        <li>See your information: use “Download my data” in Account settings.</li>
        <li>Correct it: edit your profile at any time.</li>
        <li>Delete it: use “Delete my account” in Account settings.</li>
        <li>Object or withdraw consent: hide a field, remove it, or delete your account.</li>
        <li>Complain: contact us first at [privacy contact email]. You may also complain to the Information Regulator (South Africa).</li>
      </ul>

      <h2>Security</h2>
      <p>
        Passwords are hashed, photos are only sent after an authorisation check, connections use encrypted HTTPS, and
        access is limited by role. If a security compromise affects your information, we will notify you and the
        Information Regulator as POPIA requires.
      </p>

      <p className="text-sm text-slate-500">
        See also our <Link to="/terms" className="text-brand-700 underline">Terms of Use</Link>.
      </p>
    </LegalLayout>
  );
}

export function TermsPage() {
  return (
    <LegalLayout title="Terms of Use">
      <p>
        NikahPath is for adults seeking marriage. By creating an account you agree to these terms and to our{" "}
        <Link to="/privacy" className="text-brand-700 underline">Privacy Notice</Link>.
      </p>

      <h2>Who may join</h2>
      <ul>
        <li>You must be at least 18 years old and legally free to marry.</li>
        <li>You must give truthful information about yourself and use only your own photo.</li>
        <li>One account per person. Parents, walis and mahrams use their own accounts and link to the seeker.</li>
      </ul>

      <h2>How NikahPath works</h2>
      <ul>
        <li>Before you can send requests, you complete the required readiness module.</li>
        <li>A request opens a chat only after the other member accepts, any required wali approves, and a mahram is assigned.</li>
        <li>You may have at most 3 active chats, 5 requests awaiting a reply and 10 new requests a day. A chat with no messages for 3 days closes automatically.</li>
        <li>Full photos are shared only when both members agree.</li>
      </ul>

      <h2>Conduct</h2>
      <ul>
        <li>Be honest and respectful, and keep conversations appropriate and purposeful.</li>
        <li>Do not harass, deceive, impersonate, ask for money, or share another member's information or photos.</li>
        <li>Do not use NikahPath for advertising, scams or anything unlawful.</li>
      </ul>

      <h2>Safety and moderation</h2>
      <p>
        You can block or report any member. We may review reports and conversations, and suspend or ban accounts
        that break these terms. If you believe a decision about your account was wrong, you can appeal from the
        Safety Centre, or from the sign-in page if your account is restricted. You can also contact [support email].
      </p>

      <h2>No guarantees</h2>
      <p>
        We cannot verify everything members tell us. Take sensible precautions, involve your family, and meet in
        appropriate settings. Compatibility notes in the app are a starting point for conversation, not a
        prediction.
      </p>

      <h2>Ending your account</h2>
      <p>You can delete your account at any time from Account settings.</p>

      <h2>Contact</h2>
      <p>[Legal entity name], [address], [support email].</p>
    </LegalLayout>
  );
}
