import { publicEmail } from '@/content/settings';

/**
 * Seen only with JavaScript off, where the forms cannot send: says so, and gives the studio's
 * address. `what` names the thing that cannot work, for a page that is not a form.
 */
export function NeedsScript({ what = 'This form' }: { what?: string }) {
  const email = publicEmail();
  return (
    <noscript>
      <div className="mb-10 border border-rule-strong p-4 md:p-5">
        <p className="font-medium">{what} needs JavaScript</p>
        <p className="t-small text-2 mt-1.5">Please turn it on in your browser and reload the page{email ? <>, or write to us at <a href={`mailto:${email}`} className="underline underline-offset-4">{email}</a></> : null}.</p>
      </div>
    </noscript>
  );
}
