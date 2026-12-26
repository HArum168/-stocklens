import './globals.css';
import { Prompt } from 'next/font/google';
import Providers from '@/components/Providers';

const prompt = Prompt({ subsets: ['thai', 'latin'], weight: ['400', '500', '600'], display: 'swap' });

export const metadata = { title: 'StockLens', description: 'Stock, gold and forex data management & analytics' };

export default function RootLayout({ children }) {
  return (
    <html lang="th" data-theme="light">
      <body className={prompt.className}>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
