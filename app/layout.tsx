import type { Metadata } from "next";
import { DM_Sans, Fira_Code, Outfit } from "next/font/google";
import "./globals.css";

const outfit = Outfit({
  variable: "--font-outfit",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
});

const dmSans = DM_Sans({
  variable: "--font-dm-sans",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
});

const firaCode = Fira_Code({
  variable: "--font-fira-code",
  subsets: ["latin"],
  weight: ["400", "500", "600"],
});

export const metadata: Metadata = {
  title: "HackEval — AI Hackathon Portal",
  description:
    "Frosted-glass Student Submission Portal and separate Admin & Faculty Evaluation Studio.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${outfit.variable} ${dmSans.variable} ${firaCode.variable} h-full antialiased`}
    >
      <body className="relative min-h-full overflow-x-hidden bg-[#DCE5FD] text-[#0F172A] font-sans selection:bg-indigo-500/20 selection:text-indigo-950">
        {/* Rich luminous aurora mesh + soft subtle grid so transparent glass clearly refracts depth */}
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 -z-10 overflow-hidden"
        >
          <div
            className="absolute inset-0 opacity-45"
            style={{
              backgroundImage:
                "radial-gradient(rgba(79, 70, 229, 0.14) 1px, transparent 1px)",
              backgroundSize: "24px 24px",
            }}
          />
          <div className="absolute -left-24 -top-24 h-[520px] w-[520px] rounded-full bg-[#818CF8]/55 blur-[105px]" />
          <div className="absolute right-[-70px] top-[8%] h-[480px] w-[480px] rounded-full bg-[#38BDF8]/48 blur-[105px]" />
          <div className="absolute bottom-[-120px] left-[22%] h-[500px] w-[560px] rounded-full bg-[#A78BFA]/45 blur-[115px]" />
          <div className="absolute bottom-[14%] right-[14%] h-[360px] w-[360px] rounded-full bg-[#5EEAD4]/40 blur-[100px]" />
        </div>
        {children}
      </body>
    </html>
  );
}
