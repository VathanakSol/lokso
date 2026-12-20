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
        "Can I recover a previous password or API key?",
        "Open the item and expand Previous passwords or Previous keys. Lokso keeps up to five previous values from changes made with version history enabled. All space members can view them. Editors and managers can choose Restore, review the value and save it. This does not change the password on the service.",
      ],
      [
        "When will Lokso remind me about expiration?",
        "Set an expiration date under Additional details. Starting 30 days before that date, Home and Security show reminders while the vault is open. Update or clear the date after renewal.",
      ],
      [
        "How do encrypted backups work?",
        "Under Security, back up one space you manage at a time. You can see when each was last backed up, and we remind you after 30 days. Save the .lokso file and store its separate passphrase safely. The file includes active items and previous versions. Anyone with both can read it even after losing access to the space. Restore creates a new private space. It does not recover an account, members, Trash, private links or activity.",
      ],
      [
        "How do I restore a password?",
        "If you manage the space, open Passwords and choose Trash. Restore returns the password to everyone with access to that space. Private links stay revoked. Deleting a password forever or deleting its space can’t be undone.",
      ],
      [
        "Can I save an SSH key for a server?",
        "Yes. Choose Server when you add a password, then SSH key or Both. Paste the private key or choose its file, and add its passphrase if it has one. Everyone in the space can copy the key. Lokso doesn’t keep old keys or include keys in private links.",
      ],
      [
        "How do I copy the SSH command for a server?",
        "Open the server and copy the line called SSH command, then paste it into your terminal. It appears when the server has a plain address and username, and its protocol is SSH or not specified. It never includes the password or key.",
      ],
      [
        "Can I move a password to another space?",
        "Yes, if you manage the space it is in and can add to the other one. Open the password and choose Move. Old passwords move with it. Its private links stop working, and its activity so far stays with the old space. People who could see it before may have kept it.",
      ],
      [
        "How do I save a login with the browser extension?",
        "Type the login on the website, then click Lokso before you press the site’s own sign-in button. Save it as a new login, or update one you already have. The vault has to be open and unlocked in the same window.",
      ],
      [
        "What should we change when someone leaves?",
        "After removing a person, an admin sees the passwords they used under Security, in “Change after someone left”. Most get ticked when you save a new password in Lokso, and you can tick or untick any of them. Change it on the site first: Lokso can’t do that for you.",
      ],
      [
        "What can I save in custom fields?",
        "Add up to 10 extra labels and values when creating or editing a password. Values are hidden until revealed. Everyone in the space can copy them. Private links exclude custom fields.",
      ],
      [
        "How do I bring in my old passwords?",
        "Save them as a CSV file from your browser or old password app, then choose Import on Home. Delete the file afterwards: anyone can read it.",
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
        "How do I request access?",
        "Ask a manager for a request link. They can copy it from the People tab of a space. Open the link, choose view or edit and send your request. The link alone gives no access. Check the bell for a decision or to cancel.",
      ],
      [
        "How do I approve a request?",
        "Open Notifications and choose Review. Check the person and role, set an optional end date and approve. Verify their safety code if prompted. They will have access to every active password and its previous versions in this space.",
      ],
      [
        "How do I change access for several people?",
        "Under Shared, find Member access. Select up to 50 memberships across spaces you manage, choose a role or Remove access, then review and confirm. After removal, open each space marked Needs a new lock to replace its key.",
      ],
      [
        "What is a safety code?",
        "A code that proves a teammate is really who they say they are. Ask them for theirs by phone or chat, outside Lokso. You only do this once per person.",
      ],
      [
        "Can I send a password to someone outside the team?",
        "Yes, if you can manage its space. Open the space under Shared and make a private link. Anyone who has the link can open it, so send it only to them.",
      ],
      [
        "How do I delete a space?",
        "Open it under Shared and choose Delete space. You need to be able to manage it. This deletes every password in it for everyone, and can’t be undone.",
      ],
    ],
  },
  {
    title: "If something goes wrong",
    questions: [
      [
        "How do I know if a password was leaked?",
        "Under Security, choose Check for leaks. Your browser asks Have I Been Pwned, an outside service, and sends only a small piece of a scrambled copy of each password, never the password itself. Like any website, it can see your internet address and the address of your vault. Nothing is sent until you choose it.",
      ],
      [
        "I forgot my master password",
        "Choose Forgot password? when you sign in. You need the recovery key you saved when you joined, and a code from your phone or a backup code.",
      ],
      [
        "Can I unlock with my face or fingerprint?",
        "Yes, if your device has Windows Hello, Face ID, Touch ID or a similar screen lock, and an up-to-date browser. Turn it on under Account and security, in each browser you use. Your device checks you, and Lokso never sees your face. Your device also accepts its own PIN or password, so anyone who knows that could open your vault while you’re signed in. Don’t use it on a shared device. You still need your master password to sign in. After you change it, each browser turns this off the next time you sign in there.",
      ],
      [
        "Why am I asked “Was this you?”",
        "We show it when your account is used from another browser, when its password, phone or backup codes change, after several failed tries to get in, when someone has your master password right but not your code, and when someone opens your private link. You need to dismiss it on each device, so nobody else can hide it from you.",
      ],
      [
        "Does Lokso email me about my account?",
        "If email is set up on your server, yes: when your account is used from a new browser, when your password, phone or backup codes change, after several failed tries to get in, and when someone asks to replace your phone. It isn’t sent when someone opens your private link. These emails can’t be turned off in Lokso, and they never contain a password. Under Security you can see if email is set up.",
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
        "Sign in with your master password, then choose “Lost your phone and your backup codes?”. You get a reset code to keep. Speak to your admin, who approves it on their Security screen. After 24 hours, sign in with your master password and the code, and connect a new phone. This doesn’t work if you also forgot your master password, or if you are the only admin. If you get an email about this and it wasn’t you, sign in to stop it, or call your admin, who can stop it too. So keep your backup codes somewhere safe, away from your phone.",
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
