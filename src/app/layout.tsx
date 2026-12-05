import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'PromptWars — Binary Search AI Learning Companion',
  description: 'Teach, Don’t Tell: Interactive Binary Search Socratic tutor.',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
