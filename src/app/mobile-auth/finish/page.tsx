import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { issueMobileCode, mobileSecretPattern } from "@/lib/mobile-auth";

export const metadata = { referrer: "no-referrer", robots: { index: false } };

export default async function FinishMobileAuth({ searchParams }: { searchParams: Promise<{ challenge?: string }> }) {
  const { challenge } = await searchParams;
  const session = await getServerSession(authOptions);
  const code = session?.user?.id && typeof challenge === "string" && mobileSecretPattern.test(challenge)
    ? await issueMobileCode(session.user.id, challenge) : null;
  return <main className="mx-auto max-w-sm p-6">
    <h1 className="text-2xl font-bold">Return to GitGud</h1>
    {code ? <>
      <p className="mt-2">Continue on Android as {session?.user?.email ?? session?.user?.name ?? "your GitGud account"}.</p>
      <a className="grad-primary rounded inline-block mt-4 p-2" href={`com.gitgud.app://auth?code=${code}&challenge=${challenge}`}>Open GitGud</a>
    </> : <p>Start sign-in again from the GitGud app.</p>}
  </main>;
}
