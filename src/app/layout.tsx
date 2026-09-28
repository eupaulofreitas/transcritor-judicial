import type { Metadata } from 'next';
import { Geist, Geist_Mono } from 'next/font/google';
import './globals.css';
import { AuthProvider } from '@/infrastructure/auth/auth-context';

const geistSans = Geist({
  variable: '--font-geist-sans',
  subsets: ['latin'],
});

const geistMono = Geist_Mono({
  variable: '--font-geist-mono',
  subsets: ['latin'],
});

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  applicationName: 'Transcritor Judicial',
  title: 'Transcritor Judicial | Transcrição e Diarização Jurídica',
  description:
    'Transcrição de audiências e depoimentos com identificação de falantes e isolamento por usuário.',
  openGraph: {
    title: 'Transcritor Judicial | Transcrição e Diarização Jurídica',
    description:
      'Transcrição de audiências e depoimentos com identificação de falantes e isolamento por usuário.',
    siteName: 'Transcritor Judicial',
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="pt-BR" className={`${geistSans.variable} ${geistMono.variable}`}>
      <body>
        <AuthProvider>{children}</AuthProvider>
      </body>
    </html>
  );
}
