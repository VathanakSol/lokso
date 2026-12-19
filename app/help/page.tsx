import type { Metadata } from "next";
import Link from "next/link";
import { Logo } from "@/components/logo";
import { buttonVariants } from "@/components/ui/button";

export const metadata: Metadata = {
  title: "Quick guide · Lokso",
  description: "How to use Lokso, in a few short answers.",
};

const GUIDE: { title: string; questions: [question: string, answer: string][] }[] = [
  {
    title: "Getting started",
    questions: [
      [
        "How do I get an account?",
        "Ask your admin to invite you. You’ll get a link, by email or from them. It works once, for 7 days, and only with the email address it was made for.",
      ],
      [
        "What is the master password?",
        "The one password you remember. It opens your vault on your device. We never see it, so we can’t reset it for you.",
      ],
      [
        "Why do I need a code from my phone?",
        "It keeps your account safe even if someone learns your master password. Use any authenticator app.",
      ],
    ],
  },
  {
    title: "Everyday use",
    questions: [
      [
        "How do I find a password?",
        "Press Ctrl K (or ⌘ K on a Mac) on Home or Passwords and type part of its name, website, username or space.",
      ],
      [
        "Why did my vault lock?",
        "It locks when you reload the page, press Lock, or step away for a while. You can change how long under Security, in Safety settings.",
      ],
      [
        "How do I bring in my old passwords?",
        "Save them as a CSV file from your browser or old password app, then choose Import from a file on Home. Delete the file afterwards: anyone can read it.",
      ],
    ],
  },
  {
    title: "Sharing",
    questions: [
      [
        "How do I share with my team?",
        "Put passwords in a space, open it under Shared, and add people. Everyone in a space can use all the passwords in it.",
      ],
      [
        "What is a safety code?",
        "A code that proves a teammate is really who they say they are. Ask them for theirs by phone or chat, outside Lokso. You only do this once per person.",
      ],
      [
        "Can I send a password to someone outside the team?",
        "Yes, if you can manage its space. Open the space under Shared and make a private link. Anyone who has the link can open it, so send it only to them.",
      ],
    ],
  },
  {
    title: "If something goes wrong",
    questions: [
      [
        "I forgot my master password",
        "Choose Forgot password? when you sign in. You need the recovery key you saved when you joined, and a code from your phone or a backup code.",
      ],
      [
        "Why am I asked “Was this you?”",
        "We show it when your account is used from another browser, when its password, phone or backup codes change, after several failed tries to get in, when someone has your master password right but not your code, and when someone opens your private link. You need to dismiss it on each device, so nobody else can hide it from you.",
      ],
      [
        "Someone may have seen my master password",
        "Choose a new one under Account and security. Your other devices are signed out, and your recovery key stays the same. If they may have got into your vault, change the passwords inside it too.",
      ],
      [
        "I lost my phone",
        "Use one of your backup codes in place of the phone code. Then connect a new phone under Account and security.",
      ],
      [
        "I lost my phone and my backup codes",
        "You can’t get back in, and neither we nor your admin can open your vault for you. Keep your backup codes and recovery key somewhere safe, away from your phone.",
      ],
    ],
  },
];

// Public, so people who cannot sign in can read it.
export default function Page() {
  return (
    <main className="mx-auto grid w-full max-w-180 gap-8 px-4 py-9 sm:px-8">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <Logo />
        <Link href="/" className={buttonVariants({ variant: "outline", className: "h-10" })}>
          Open my vault
        </Link>
      </header>
      <div className="grid gap-1.5">
        <h1 className="text-3xl font-extrabold tracking-tight">Quick guide</h1>
        <p className="text-muted-foreground">Short answers to what people ask most.</p>
      </div>
      {GUIDE.map(({ title, questions }) => (
        <section key={title} className="rounded-[20px] border bg-card p-5 sm:p-6">
          <h2 className="text-[19px] font-bold">{title}</h2>
          <dl>
            {questions.map(([question, answer]) => (
              <div key={question} className="border-b py-4 last:border-b-0 last:pb-0">
                <dt className="font-semibold">{question}</dt>
                <dd className="mt-1 text-[15px] leading-relaxed text-muted-foreground">{answer}</dd>
              </div>
            ))}
          </dl>
        </section>
      ))}
      <p className="text-sm text-muted-foreground">Still stuck? Ask your IT admin.</p>
    </main>
  );
}
