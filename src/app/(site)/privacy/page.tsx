import Link from "next/link";
import { assistantEnabled } from "@/lib/features";
import { LegalPage } from "@/components/content/LegalPage";
import { pageMetadata } from "@/lib/seo";
import { site } from "@/content/site";

export const metadata = pageMetadata({
  title: "Privacy Policy",
  description: "How LARA Solutions collects, uses and protects personal information submitted through this website.",
  path: "/privacy",
});

export default function PrivacyPage() {
  const email = site.contact.email ?? "[privacy contact email]";
  return (
    <LegalPage title="Privacy Policy" path="/privacy" updated="7 November 2026">
      <p>
        This Privacy Policy explains how {site.legalName} (“LARA Solutions”, “we”, “us”) collects, uses and protects personal information when you visit
        this website or contact us. Our office is at {site.contact.address}.
      </p>

      <h2>Information we collect</h2>
      <ul>
        <li>
          <strong>Information you provide:</strong> when you submit the contact form, the AI Opportunity Finder roadmap request{assistantEnabled() ? ", the website assistant consultation form" : ""} or the newsletter form, we collect the details you enter — such as your name, business name, email address, phone number,
          country, industry, areas of interest, budget range and message.
        </li>
        <li>
          <strong>Opportunity Finder answers:</strong> your answers are processed in your browser to show results. They are only sent to us if you request a
          personalised roadmap.
        </li>
        {assistantEnabled() && (
        <li>
          <strong>Website assistant:</strong> questions you type into the assistant are processed to generate an answer. If the AI-assisted mode is enabled, your
          question and recent messages in that chat are sent to Google&apos;s Gemini API solely to produce a reply, and are not used to identify you. On
          Gemini&apos;s free tier, Google states it may use submitted content to improve its products, so please don’t share personal, confidential or
          sensitive information in the chat.
        </li>
        )}
        <li id="ai-tools">
          <strong>LARA AI Lab (free tools: ContainerIQ and the AI writing tools):</strong> to use the tools you create one free AI Lab account. We collect your name and email address and, if you choose
          to give them, your business name, phone/WhatsApp number and newsletter preference. If you sign in with Google, we receive your name and email address
          from Google. Passwords are handled by our authentication provider, Supabase, which stores them in hashed form; we never see them. Account details are
          stored with Supabase. We use them to run your account, keep the tools fair and secure, and contact you about the AI Lab or our services (and, only if you
          opt in, send LARA Solutions updates). You can update your details or permanently delete your account at any time in your AI Lab account settings.
          What you type into an AI writing tool is sent to Google&apos;s Gemini API solely to generate your result; we do not store your inputs or results. The tools use
          Gemini&apos;s free tier, under which Google states it may use submitted content to improve its products, so please don&apos;t enter personal,
          confidential or sensitive information. For each result we record which tool was used, when, whether it succeeded and how many AI tokens it used
          (never what you typed or the result), linked to your account, to manage fair-use limits and costs. If you delete your account, these records are
          kept only as anonymous counts.
        </li>
        <li id="container-iq">
          <strong>LARA ContainerIQ (container loading planner):</strong> calculations run in your browser and your cargo details stay on your device. If
          you upload a document to fill in the cargo (a packing list, spreadsheet, e-mail, photo or any other file), it is read in your browser and is not
          uploaded. If the package sizes can&apos;t be found in your browser (for example in a photo, a scan or an unusual layout), the document&apos;s
          text (or, for a photo or scanned PDF, the file itself) is then sent automatically to Google&apos;s Gemini API to pick out the cargo lines
          &mdash; unless you switch off &ldquo;Check with AI when sizes can&apos;t be found&rdquo; next to the upload box. You can also choose
          &ldquo;Read it with AI&rdquo; yourself. We
          don&apos;t store the document or the result; we record only that an AI reading happened, whether it succeeded and how many AI tokens it used. AI
          reading uses Gemini&apos;s free tier, under which Google states it may use submitted content to improve its products, so please switch it off
          for confidential documents. Choosing the containers and planning them also runs in your browser. Only if you choose
          &ldquo;Explain with AI&rdquo; is a summary of its results (the container options, with your cargo names, sizes and weights &mdash; not your files)
          sent to Gemini for a plain-language explanation, under the same terms. To prevent misuse, AI reading and AI explanations are limited per visitor
          using your IP address, which is held briefly in server memory and not stored.
        </li>
        <li id="qsr-compass">
          <strong>LARA QSR Compass (restaurant location and feasibility planner):</strong> no account is needed. Everything you enter is calculated in your
          browser and saved only on your device (in your browser&apos;s local storage) so you can come back to it; use &ldquo;Reset&rdquo; to delete it.
          Exported files and PDF reports are created on your device. Nothing you enter is sent to us or to any AI service. If you choose to request a
          consultation, we receive only what you type in that form and, if you tick the box, the short results summary shown to you before sending (no site
          addresses, rents or financial model); it is handled like any other enquiry.
        </li>
        <li>
          <strong>Technical information:</strong> for security and spam prevention we record your IP address, browser user agent and the referring page
          with each submission. To understand which of our marketing works, enquiries and AI Lab sign-ups also record how you first arrived during that
          visit: the page you landed on, the website that referred you, any campaign tags in the link and, if you came from a Google ad, Google&apos;s click
          ID. This is kept in your browser only for the visit and is sent to us only with a form or sign-up.
        </li>
        <li>
          <strong>Analytics:</strong> if enabled, we use analytics tools (such as Google Analytics) to understand how the website is used — only after you opt in through the cookie banner. You can change your choice at any time via “Cookie settings” in the footer.
        </li>
      </ul>

      <h2>How we use your information</h2>
      <ul>
        <li>To respond to your enquiry and arrange consultations you request.</li>
        <li>To send newsletters, only if you have subscribed — you can unsubscribe at any time.</li>
        <li>To protect the website against spam and abuse.</li>
        <li>To improve our website and services.</li>
      </ul>
      <p>We do not sell your personal information. [State legal bases for processing, e.g. consent and legitimate interests, where applicable.]</p>

      <h2>Service providers</h2>
      <p>
        We use trusted providers to operate this website, such as hosting, database storage, email delivery, CRM and analytics services. They process data
        on our behalf under appropriate agreements. [List providers once confirmed.]
      </p>

      <h2>International transfers</h2>
      <p>[Describe where data is stored and safeguards for international transfers, if applicable.]</p>

      <h2>Data retention</h2>
      <p>We keep enquiry data only as long as needed for the purposes above, then delete or anonymise it. [Specify retention periods.]</p>

      <h2>Your rights</h2>
      <p>
        Depending on where you live, you may have rights to access, correct, delete or restrict the use of your personal information, and to object to
        processing or withdraw consent. To exercise these rights, contact us at {email}.
      </p>

      <h2>Security</h2>
      <p>
        We use appropriate technical and organisational measures to protect your information, including encrypted connections, restricted access to stored
        data and keeping secret credentials out of the browser.
      </p>

      <h2>Contact</h2>
      <p>
        Questions about this policy can be sent to {email} or through our <Link href="/contact">contact page</Link>.
      </p>
    </LegalPage>
  );
}
