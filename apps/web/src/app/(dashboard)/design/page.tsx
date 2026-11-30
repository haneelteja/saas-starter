"use client";
import { useState, type ReactNode } from "react";
import { CalendarClock, Mail, MessageCircle, Send, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { KpiCard } from "@/components/ui/kpi-card";
import { StatStrip } from "@/components/ui/stat-strip";
import { EmptyState } from "@/components/ui/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { TimePicker } from "@/components/TimePicker";
import { segmentClass, segmentTrackClass, tabClass, tabCountClass, tabListClass } from "@/lib/tabs";

/**
 * The app's building blocks in one place (not in the menu): open /design to
 * check a component, a colour token or a pattern before building a page.
 * Everything here is the real component, so it follows the theme toggle.
 */

const TOKENS: { name: string; v: string; note: string }[] = [
  { name: "Brand", v: "--brand", note: "Primary buttons, active states" },
  { name: "Brand ink", v: "--brand-ink", note: "Brand-coloured text and links" },
  { name: "Accent A", v: "--email", note: "A second accent colour, for a category" },
  { name: "Accent B", v: "--wa", note: "A third accent colour, for another category" },
  { name: "Good", v: "--ok", note: "Done, replied, connected" },
  { name: "Warning", v: "--warn", note: "Needs attention" },
  { name: "Bad", v: "--bad", note: "Blocking, failed, bounced" },
  { name: "Canvas", v: "--bg", note: "Page background" },
  { name: "Card", v: "--panel", note: "Panels and cards" },
  { name: "Line", v: "--line", note: "Borders and dividers" },
  { name: "Pinned bar", v: "--side", note: "Unsaved-changes bars (the sidebar follows the theme)" },
];

function Block({ title, note, children }: { title: string; note: string; children: ReactNode }) {
  return (
    <section className="panel" aria-labelledby={`d-${title}`}>
      <h2 id={`d-${title}`} className="text-base font-semibold">
        {title}
      </h2>
      <p className="mb-4 text-sm text-muted-foreground">{note}</p>
      {children}
    </section>
  );
}

export default function DesignPage() {
  const [tab, setTab] = useState(0);
  const [seg, setSeg] = useState(0);
  const [time, setTime] = useState("09:30");
  return (
    <>
      <div className="top">
        <div>
          <h1 className="font-display text-[26px] font-semibold tracking-tight">Design system</h1>
          <p>The components and rules every page uses. Use these, not one-off styles.</p>
        </div>
      </div>
      <div className="flex flex-col gap-4">
        <Block title="Colour tokens" note="Defined once in globals.css for light and dark. Use the token, never a raw hex.">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {TOKENS.map((t) => (
              <div key={t.v} className="flex items-center gap-3">
                <span className="h-10 w-10 shrink-0 rounded-lg border border-border" style={{ background: `var(${t.v})` }} />
                <span className="min-w-0">
                  <span className="block text-sm font-semibold">{t.name}</span>
                  <code className="block text-xs text-muted-foreground">{t.v}</code>
                  <span className="block truncate text-xs text-muted-foreground">{t.note}</span>
                </span>
              </div>
            ))}
          </div>
        </Block>

        <Block title="Type" note="One scale. 12px is the smallest text anywhere in the app.">
          <div className="flex flex-col gap-2">
            <p className="font-display text-[26px] font-semibold tracking-tight">Page title · Bricolage Grotesque 26 / semibold</p>
            <p className="text-lg font-semibold">Section heading · 18 / semibold</p>
            <p className="text-base font-semibold">Card heading · 16 / semibold</p>
            <p className="text-sm">Body · IBM Plex Sans 14. Most text, table cells and form fields.</p>
            <p className="text-xs text-muted-foreground">Caption · 12. Hints, timestamps and labels. Never smaller.</p>
          </div>
        </Block>

        <Block title="Buttons" note="One primary action per area. Destructive actions confirm first. Labels say what happens: “Start sequence”, not “Submit”.">
          <div className="flex flex-wrap items-center gap-2">
            <Button>Primary</Button>
            <Button variant="secondary">Secondary</Button>
            <Button variant="outline">Outline</Button>
            <Button variant="ghost">Ghost</Button>
            <Button variant="destructive">Delete</Button>
            <Button variant="link">Link</Button>
            <Button size="sm">Small</Button>
            <Button disabled>Disabled</Button>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button className="btn primary">.btn.primary</button>
            <button className="btn">.btn</button>
            <button className="btn small">.btn.small</button>
            <button className="btn small danger">.btn.small.danger</button>
          </div>
        </Block>

        <Block title="Status" note="Status is shown with colour and an icon or word, never colour alone.">
          <div className="flex flex-wrap items-center gap-2">
            <Badge>Default</Badge>
            <Badge variant="success">Replied</Badge>
            <Badge variant="destructive">Bounced</Badge>
            <Badge variant="secondary">Paused</Badge>
            <Badge variant="outline">Outline</Badge>
          </div>
          <ul className="mt-3 divide-y divide-border text-sm">
            <li className="py-2 text-rose-600 dark:text-rose-400">Blocking: nothing works until this is fixed.</li>
            <li className="py-2 text-amber-600 dark:text-amber-400">Needs attention: works, but something is missing.</li>
            <li className="py-2 text-sky-600 dark:text-sky-400">Info: good to know.</li>
            <li className="py-2 text-emerald-600 dark:text-emerald-400">Done: all set.</li>
          </ul>
        </Block>

        <Block title="Tabs" note="Underline tabs switch sections of a page; segmented tabs toggle between a few views.">
          <div className={tabListClass} role="tablist">
            {["First", "Second", "Third"].map((l, i) => (
              <button key={l} type="button" role="tab" aria-selected={tab === i} className={tabClass(tab === i, i === 0 ? "email" : i === 1 ? "whatsapp" : undefined)} onClick={() => setTab(i)}>
                {i === 0 ? <Mail className="h-4 w-4" /> : i === 1 ? <MessageCircle className="h-4 w-4" /> : null}
                {l}
                <span className={tabCountClass(tab === i)}>{[12, 4, 7][i]}</span>
              </button>
            ))}
          </div>
          <div className={`${segmentTrackClass} mt-4`}>
            {["All", "Active", "Archived"].map((l, i) => (
              <button key={l} type="button" aria-pressed={seg === i} className={segmentClass(seg === i)} onClick={() => setSeg(i)}>
                {l}
              </button>
            ))}
          </div>
        </Block>

        <Block title="Numbers" note="Headline numbers sit in one strip with dividers, not a grid of identical cards. Colour a number only when it needs attention.">
          <StatStrip
            stats={[
              { label: "Items", value: "818", sub: "in Acme" },
              { label: "Active", value: "612", sub: "75% of items" },
              { label: "Done", value: "41", sub: "9 this week" },
              { label: "Due now", value: "23", sub: "18 + 5", tone: "attention" },
            ]}
          />
          <p className="mt-3 text-sm text-muted-foreground">Clickable filter tiles use KpiCard:</p>
          <div className="mt-2 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <KpiCard compact label="Due now" value="23" icon={CalendarClock} accent="amber" onClick={() => undefined} active />
            <KpiCard compact label="Later today" value="12" icon={Send} accent="sky" onClick={() => undefined} />
          </div>
        </Block>

        <Block title="Inputs" note="Labels above fields; hints below in 12px; errors say what to do.">
          <div className="grid max-w-2xl gap-x-4 sm:grid-cols-2">
            <div className="field">
              <label htmlFor="d-name">Display name</label>
              <input id="d-name" placeholder="Who this belongs to" />
              <p className="hint">Shown to your team.</p>
            </div>
            <div className="field">
              <label htmlFor="d-time">Starts at</label>
              <TimePicker value={time} onChange={setTime} label="Start time" />
            </div>
          </div>
        </Block>

        <Block title="Loading and empty" note="Skeletons in the shape of the content while loading; an empty state always says what to do next.">
          <div className="grid gap-4 md:grid-cols-2">
            <div className="flex flex-col gap-2">
              <Skeleton className="h-5 w-1/3" />
              <Skeleton className="h-4 w-full" />
              <Skeleton className="h-4 w-5/6" />
              <Skeleton className="h-4 w-2/3" />
            </div>
            <EmptyState icon={Users} title="Nothing here yet" description="Say what to do next, with one clear action." action={<Button size="sm">Add one</Button>} />
          </div>
        </Block>

        <Block title="Patterns" note="Where things go.">
          <ul className="list-disc space-y-1 pl-5 text-sm">
            <li>Page header: title, one line on what the page is for, page actions on the right (rare ones in a “More” menu).</li>
            <li>Edits that need saving show the pinned “Unsaved changes” bar; switches save immediately and say so.</li>
            <li>Details open in a side drawer; confirmations and forms open in a dialog.</li>
            <li>Every “blocked” message names the reason and links to the fix.</li>
            <li>Phones: bottom tab bar, cards instead of wide tables, 44px tap targets.</li>
          </ul>
        </Block>
      </div>
    </>
  );
}
