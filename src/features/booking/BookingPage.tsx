import { useEffect, useRef, useState } from 'react';
import { CalendarPlus } from 'lucide-react';
import type { AvailableSlot, BookingConfig, BookingConfirmation } from '@shared/booking';
import { CALL_WINDOWS, INTENT_OPTIONS, callRequestSchema, toFieldErrors } from '@shared/enquiry';
import type { EnquiryAccepted, IntentOption } from '@shared/enquiry';
import { formatDay, formatTime, prettyZone, timeZoneOptions, zoneLabel } from '@shared/timezone';
import { Container, Section } from '@/components/layout/Section';
import { Checkbox, ChoiceGroup, ErrorSummary, Honeypot, SelectField, TextArea, TextField } from '@/components/forms/Field';
import { useFormErrors } from '@/components/forms/useFormErrors';
import { NeedsScript } from '@/components/forms/NeedsScript';
import { Alert } from '@/components/ui/Alert';
import { AppLink } from '@/components/ui/AppLink';
import { Button, ButtonLink } from '@/components/ui/Button';
import { Spinner } from '@/components/ui/Spinner';
import { serviceName } from '@/content/serviceIndex';
import { track } from '@/lib/analytics';
import { apiRequest, newIdempotencyKey, pageOpenedAt, timeSpent } from '@/lib/api';
import type { ApiResult } from '@/lib/api';
import { Icon } from '@/lib/icon';
import { PageHeader } from '../shared/PageHeader';
import { downloadIcs, icsFor } from './ics';
import { MockBanner } from './MockBanner';
import { detectTimeZone, SlotPicker } from './SlotPicker';

/** The last answer in this visit: coming Back, the page is whole at once and opens at the place it was left. */
let known: BookingConfig | undefined;

/**
 * Book a call (V10 §14, V11.17). Uses live provider availability; never invents
 * slots and never shows success before the provider confirms. When no provider
 * is connected, it offers a server-accepted call request instead of a fake booking.
 */
export default function BookingPage() {
  const [config, setConfig] = useState<{ status: 'loading' } | { status: 'error'; message: string } | { status: 'ready'; config: BookingConfig }>(known ? { status: 'ready', config: known } : { status: 'loading' });
  // Trying again leaves the call request form, and whatever is in it, where it is.
  const [retrying, setRetrying] = useState(false);
  const load = async () => {
    const res = await apiRequest<BookingConfig>('/api/booking/config');
    if (res.ok) known = res.data;
    if (res.ok || !known) setConfig(res.ok ? { status: 'ready', config: res.data } : { status: 'error', message: res.message });
    setRetrying(false);
  };
  const retry = () => {
    if (retrying) return;
    setRetrying(true);
    void load();
  };
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial fetch
    void load();
  }, []);

  return (
    <>
      <PageHeader
        crumbs={[{ label: 'Home', to: '/' }, { label: 'Book a call', to: '/book-a-call' }]}
        eyebrow="Book a call"
        title="Start with a conversation."
        intro="A discovery call is a chance to talk through your idea, objectives and constraints, and agree sensible next steps."
      />
      <Section spacing="tight" className="pt-0 md:pt-0">
        <Container>
          <div className="max-w-3xl">
            <NeedsScript />
            {config.status === 'loading' ? (
              <p className="t-small text-2 flex items-center gap-3" role="status" data-needs-js><Spinner /> Checking scheduling…</p>
            ) : config.status === 'error' ? (
              <div className="space-y-10">
                <Alert tone="error" title="Scheduling could not be reached"><p>{config.message}</p><p><button type="button" className="underline underline-offset-4" aria-disabled={retrying} onClick={retry}>{retrying ? 'Trying again…' : 'Try again'}</button>, or send a call request below.</p></Alert>
                <CallRequestForm />
              </div>
            ) : config.config.mode === 'unavailable' ? (
              <div className="space-y-10">
                <Alert tone="info" title="Online scheduling is not connected yet" live={false}>
                  <p>Tell us when suits you and we will reply by email with a proposed time in your time zone. This is a request, not a confirmed booking.</p>
                </Alert>
                <CallRequestForm />
              </div>
            ) : (
              <BookingFlow config={config.config} />
            )}
          </div>
        </Container>
      </Section>
    </>
  );
}

function BookingFlow({ config }: { config: BookingConfig }) {
  const [meetingTypeId, setMeetingTypeId] = useState(config.meetingTypes[0]?.id ?? '');
  const [timeZone, setTimeZone] = useState('UTC');
  const [slot, setSlot] = useState<AvailableSlot | null>(null);
  const [form, setForm] = useState({ name: '', email: '', company: '', notes: '', consent: false });
  const change = (answer: Partial<typeof form>) => { setForm({ ...form, ...answer }); answerChanged(...Object.keys(answer)); };
  const { errors, setErrors, answerChanged, beside } = useFormErrors();
  const [stage, setStage] = useState<'choose' | 'details' | 'review'>('choose');
  const [submitting, setSubmitting] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [refresh, setRefresh] = useState(0);
  const [confirmed, setConfirmed] = useState<BookingConfirmation | null>(null);
  const key = useRef(newIdempotencyKey());
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- detect browser zone after hydration
    setTimeZone(detectTimeZone());
  }, []);
  const meeting = config.meetingTypes.find((m) => m.id === meetingTypeId);
  const go = (s: typeof stage) => { setStage(s); requestAnimationFrame(() => heading.current?.focus()); };

  const toReview = () => {
    const e: Record<string, string> = {};
    if (form.name.trim().length < 2) e.name = 'Enter your name.';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) e.email = 'Enter an email address in the format name@example.com.';
    if (!form.consent) e.consent = 'Please confirm you agree so we can arrange the call.';
    setErrors(e);
    if (Object.keys(e).length) return requestAnimationFrame(() => document.getElementById('error-summary')?.focus());
    go('review');
  };

  const confirm = async () => {
    if (!slot || !meeting) return;
    setSubmitting(true);
    setFailure(null);
    const res = await apiRequest<{ confirmation: BookingConfirmation }>('/api/booking/bookings', {
      body: { meetingTypeId, startAt: slot.startAt, timeZone, attendee: { name: form.name, email: form.email, company: form.company }, notes: form.notes, consent: form.consent, idempotencyKey: key.current },
    });
    setSubmitting(false);
    if (res.ok) {
      setConfirmed(res.data.confirmation);
      track({ name: 'booking_confirmed', props: { meeting_type: meetingTypeId } });
      requestAnimationFrame(() => document.getElementById('booking-confirmed')?.focus());
      return;
    }
    if (res.kind === 'conflict') {
      setSlot(null);
      setRefresh((r) => r + 1);
      setFailure(res.message);
      go('choose');
      return;
    }
    if (res.kind === 'validation' && res.fieldErrors) { setErrors(Object.fromEntries(Object.entries(res.fieldErrors).map(([k, v]) => [k.replace('attendee.', ''), v]))); go('details'); return; }
    setFailure(res.message);
  };

  if (confirmed && meeting) {
    const manage = `/book-a-call/manage?token=${encodeURIComponent(confirmed.manageToken)}`;
    return (
      <div id="booking-confirmed" tabIndex={-1} className="space-y-8 outline-none">
        {config.mode === 'mock' ? <MockBanner /> : null}
        <p className="t-label text-gold">{config.mode === 'mock' ? 'Mock confirmation' : 'Confirmed by the calendar'}</p>
        <h2 className="t-display-2">{config.mode === 'mock' ? 'Simulated booking created.' : 'Your call is booked.'}</h2>
        <dl className="border-y border-rule py-6 space-y-3">
          <div className="grid gap-1 md:grid-cols-[10rem_1fr]"><dt className="text-2">Meeting</dt><dd>{meeting.name} · {meeting.durationMinutes} minutes</dd></div>
          <div className="grid gap-1 md:grid-cols-[10rem_1fr]"><dt className="text-2">When</dt><dd data-testid="booking-when">{formatDay(confirmed.startAt, timeZone)}, {formatTime(confirmed.startAt, timeZone)}–{formatTime(confirmed.endAt, timeZone)} {zoneLabel(confirmed.startAt, timeZone)}</dd></div>
          <div className="grid gap-1 md:grid-cols-[10rem_1fr]"><dt className="text-2">Time zone</dt><dd>{prettyZone(timeZone)}</dd></div>
        </dl>
        <div className="flex flex-wrap gap-3">
          <Button variant="secondary" onClick={() => downloadIcs('weamaze-visionary-call.ics', icsFor({ bookingId: confirmed.bookingId, startAt: confirmed.startAt, endAt: confirmed.endAt, title: `${meeting.name} — WeAmaze Visionary`, description: `Manage: ${window.location.origin}${manage}` }))}>
            <Icon as={CalendarPlus} size={18} /> Add to calendar
          </Button>
          <ButtonLink to={manage} variant="quiet">Reschedule or cancel</ButtonLink>
        </div>
        <p className="t-small text-2">Keep the reschedule link private: anyone with it can change this booking.</p>
      </div>
    );
  }

  return (
    <div className="space-y-10">
      {config.mode === 'mock' ? <MockBanner /> : null}
      <p className="t-meta text-2" aria-live="polite">Step {stage === 'choose' ? 1 : stage === 'details' ? 2 : 3} of 3</p>
      <h2 ref={heading} tabIndex={-1} className="t-display-3 outline-none">{stage === 'choose' ? 'Choose a meeting and a time' : stage === 'details' ? 'Your details' : 'Review and confirm'}</h2>
      {failure && stage === 'choose' ? <Alert tone="warning" title="That time is no longer available"><p>{failure}</p></Alert> : null}

      {stage === 'choose' ? (
        <>
          <ChoiceGroup legend="Meeting type" name="meetingType" required columns={1} options={config.meetingTypes.map((m) => ({ value: m.id, label: `${m.name} · ${m.durationMinutes} min`, description: m.description }))} value={[meetingTypeId]} onChange={(v) => { setMeetingTypeId(v[0] ?? ''); setSlot(null); }} />
          {meetingTypeId ? <SlotPicker meetingTypeId={meetingTypeId} timeZone={timeZone} onTimeZone={setTimeZone} selected={slot} onSelect={(s) => { setSlot(s); setFailure(null); }} refreshKey={refresh} notice={config.notice} /> : null}
          <div className="flex flex-wrap items-center justify-between gap-4 border-t border-rule pt-8">
            <p className="t-small text-2" aria-live="polite">{slot ? <>Selected: <span className="text-ivory">{formatDay(slot.startAt, timeZone)}, {formatTime(slot.startAt, timeZone)} {zoneLabel(slot.startAt, timeZone)}</span></> : 'No time selected yet.'}</p>
            <Button icon="arrow" disabled={!slot} onClick={() => go('details')}>Continue</Button>
          </div>
        </>
      ) : null}

      {stage === 'details' ? (
        <form noValidate className="space-y-8" onSubmit={(e) => { e.preventDefault(); toReview(); }}>
          {Object.keys(errors).length ? <ErrorSummary errors={errors} labels={{ name: 'Name', email: 'Email', consent: 'Consent' }} /> : null}
          <div className="grid gap-8 md:grid-cols-2">
            <TextField label="Your name" name="name" required autoComplete="name" value={form.name} onChange={(e) => change({ name: e.target.value })} error={beside('name')} />
            <TextField label="Email" name="email" required type="email" inputMode="email" autoComplete="email" spellCheck={false} value={form.email} onChange={(e) => change({ email: e.target.value })} error={beside('email')} />
          </div>
          <TextField label="Organisation" name="company" autoComplete="organization" value={form.company} onChange={(e) => change({ company: e.target.value })} />
          <TextArea label="Anything we should know beforehand?" name="notes" rows={4} value={form.notes} onChange={(e) => change({ notes: e.target.value })} maxLength={1500} />
          <Checkbox name="consent" checked={form.consent} onChange={(v) => change({ consent: v })} error={beside('consent')} label={<>I agree that WeAmaze Visionary may use these details to arrange the call. See the <AppLink to="/privacy" className="underline underline-offset-4">privacy notice</AppLink>.</>} />
          <div className="flex flex-wrap items-center justify-between gap-4 border-t border-rule pt-8">
            <button type="button" className="inline-flex min-h-12 items-center font-medium" onClick={() => go('choose')}>Back</button>
            <Button type="submit" icon="arrow">Review</Button>
          </div>
        </form>
      ) : null}

      {stage === 'review' && slot && meeting ? (
        <div className="space-y-8">
          <dl className="space-y-3 border-y border-rule py-6">
            <div className="grid gap-1 md:grid-cols-[10rem_1fr]"><dt className="text-2">Meeting</dt><dd>{meeting.name}</dd></div>
            <div className="grid gap-1 md:grid-cols-[10rem_1fr]"><dt className="text-2">Duration</dt><dd>{meeting.durationMinutes} minutes</dd></div>
            <div className="grid gap-1 md:grid-cols-[10rem_1fr]"><dt className="text-2">Date and time</dt><dd>{formatDay(slot.startAt, timeZone)}, {formatTime(slot.startAt, timeZone)}–{formatTime(slot.endAt, timeZone)} {zoneLabel(slot.startAt, timeZone)}</dd></div>
            <div className="grid gap-1 md:grid-cols-[10rem_1fr]"><dt className="text-2">Time zone</dt><dd>{prettyZone(timeZone)}</dd></div>
            <div className="grid grid-cols-[minmax(0,1fr)] gap-1 md:grid-cols-[10rem_minmax(0,1fr)]"><dt className="text-2">Attendee</dt><dd className="[overflow-wrap:anywhere]">{form.name} · {form.email}</dd></div>
          </dl>
          <p className="t-small text-2">You will be able to reschedule or cancel using the private link shown after confirmation. The time is checked again with the calendar before it is booked.</p>
          {failure ? <Alert tone="error" title="Nothing has been booked"><p>{failure}</p></Alert> : null}
          <div className="flex flex-wrap items-center justify-between gap-4 border-t border-rule pt-8">
            <button type="button" className="inline-flex min-h-12 items-center font-medium" onClick={() => { setFailure(null); go('details'); }}>Back</button>
            <Button icon="arrow" loading={submitting} loadingLabel="Confirming with the calendar…" onClick={() => void confirm()}>{config.mode === 'mock' ? 'Confirm (mock)' : 'Confirm booking'}</Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

/** Takes the place of the long form, so it is brought into view, below the header, and focused. */
function CallRequestReceived({ reference, timeZone }: { reference: string; timeZone: string }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    box.current?.focus({ preventScroll: true });
    box.current?.scrollIntoView({ block: 'center' });
  }, []);
  return (
    <div ref={box} id="call-done" tabIndex={-1} className="outline-none">
      <Alert tone="success" title="Call request received">
        <p>Reference <span className="font-mono text-ivory" data-testid="call-reference">{reference}</span>. This is a request, not a booking: we will reply by email with a proposed time in {prettyZone(timeZone)}.</p>
      </Alert>
    </div>
  );
}

const CALL_KEY = 'wv:call-request';
const EMPTY_CALL = { name: '', email: '', organisation: '', timeZone: '', windows: [] as string[], topic: '' as '' | IntentOption, notes: '', consent: false };

/**
 * Production fallback while no scheduler is connected: a durable, server-accepted request — clearly not a booking.
 * The draft is kept in session storage (this tab only) until it is sent; consent is asked again each time.
 */
export function CallRequestForm() {
  const [form, setForm] = useState(EMPTY_CALL);
  const change = (answer: Partial<typeof form>) => { setForm({ ...form, ...answer }); answerChanged(...Object.keys(answer)); };
  const { errors, setErrors, answerChanged, beside } = useFormErrors();
  const [hp, setHp] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<ApiResult<EnquiryAccepted> | null>(null);
  const meta = useRef<{ key: string; startedAt: number } | null>(null);
  const restored = useRef(false);
  useEffect(() => {
    let saved: Partial<typeof EMPTY_CALL> | null = null;
    try { saved = JSON.parse(sessionStorage.getItem(CALL_KEY) ?? 'null') as Partial<typeof EMPTY_CALL> | null; } catch { /* storage unavailable */ }
    // Answers that were there before are not "too fast", however soon they are sent from here.
    meta.current = { key: newIdempotencyKey(), startedAt: saved?.email ? pageOpenedAt() : Date.now() };
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the draft and the browser's zone are only known here
    setForm((f) => ({ ...f, ...(saved ?? {}), consent: false, timeZone: saved?.timeZone || f.timeZone || detectTimeZone() }));
    restored.current = true;
  }, []);
  useEffect(() => {
    if (!restored.current) return;
    try { sessionStorage.setItem(CALL_KEY, JSON.stringify({ ...form, consent: undefined })); } catch { /* storage unavailable */ }
  }, [form]);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const payload = { type: 'call-request' as const, ...form, topic: form.topic || undefined };
    const v = callRequestSchema.safeParse(payload);
    if (!v.success) { setErrors(toFieldErrors(v.error)); requestAnimationFrame(() => document.getElementById('error-summary')?.focus()); return; }
    setErrors({});
    setSubmitting(true);
    const { key, startedAt } = meta.current!;
    const res = await apiRequest<EnquiryAccepted>('/api/enquiries', { body: { idempotencyKey: key, startedAt, elapsed: timeSpent(startedAt), website: hp, source: { route: '/book-a-call' }, payload } });
    if (res.ok) try { sessionStorage.removeItem(CALL_KEY); } catch { /* ignore */ }
    setSubmitting(false);
    setResult(res);
    if (res.ok) return;
    // An earlier version arrived although its reply was lost: this one goes as a new request.
    if (res.kind === 'conflict') meta.current = { key: newIdempotencyKey(), startedAt };
    if (res.kind === 'validation' && res.fieldErrors) { setErrors(res.fieldErrors); requestAnimationFrame(() => document.getElementById('error-summary')?.focus()); }
  };
  if (result?.ok) return <CallRequestReceived reference={result.data.reference} timeZone={form.timeZone} />;
  const conflict = result?.ok === false && result.kind === 'conflict';
  return (
    <form noValidate onSubmit={submit} className="relative space-y-8" aria-label="Call request">
      <Honeypot value={hp} onChange={setHp} />
      {Object.keys(errors).length ? <ErrorSummary errors={errors} labels={{ name: 'Name', email: 'Email', organisation: 'Organisation', timeZone: 'Time zone', windows: 'Preferred times', topic: 'Topic', notes: 'Notes', consent: 'Consent' }} /> : null}
      <div className="grid gap-8 md:grid-cols-2">
        <TextField label="Your name" name="name" required autoComplete="name" value={form.name} onChange={(e) => change({ name: e.target.value })} error={beside('name')} maxLength={120} />
        <TextField label="Email" name="email" type="email" inputMode="email" required autoComplete="email" spellCheck={false} value={form.email} onChange={(e) => change({ email: e.target.value })} error={beside('email')} maxLength={254} />
      </div>
      <TextField label="Organisation" name="organisation" autoComplete="organization" value={form.organisation} onChange={(e) => change({ organisation: e.target.value })} error={beside('organisation')} maxLength={160} />
      <SelectField label="Your time zone" name="timeZone" required value={form.timeZone} onChange={(e) => change({ timeZone: e.target.value })} error={beside('timeZone')}>
        {timeZoneOptions(form.timeZone).map((z) => <option key={z} value={z}>{prettyZone(z)}</option>)}
      </SelectField>
      <ChoiceGroup legend="When could a call work?" name="windows" required multiple columns={3} hint="In your time zone." options={CALL_WINDOWS.map((w) => ({ value: w.id, label: w.label }))} value={form.windows} onChange={(v) => change({ windows: v })} error={beside('windows')} />
      <SelectField label="Topic" name="topic" value={form.topic} onChange={(e) => change({ topic: e.target.value as IntentOption })}>
        <option value="">Not sure yet</option>
        {INTENT_OPTIONS.filter((o) => o !== 'help-me-define-it').map((o) => <option key={o} value={o}>{serviceName(o)}</option>)}
      </SelectField>
      <TextArea label="Anything we should know?" name="notes" rows={4} value={form.notes} onChange={(e) => change({ notes: e.target.value })} maxLength={2000} />
      <Checkbox name="consent" checked={form.consent} onChange={(v) => change({ consent: v })} error={beside('consent')} label={<>I agree that WeAmaze Visionary may use these details to arrange a call. See the <AppLink to="/privacy" className="underline underline-offset-4">privacy notice</AppLink>.</>} />
      {result && !result.ok && result.kind !== 'validation' ? <Alert tone="error" title={conflict ? 'An earlier version was already sent' : 'Your request has not been sent'}><p>{result.message}{conflict ? ' Send it as well if you would like us to have both.' : ''}</p></Alert> : null}
      <Button type="submit" loading={submitting} loadingLabel="Sending…" icon="arrow">{conflict ? 'Send this version' : 'Send call request'}</Button>
    </form>
  );
}
