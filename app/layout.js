import './globals.css';

export const metadata = {
  title: 'PayoutStructure | Company Dashboard',
  description: 'Referral payout management with a fixed 3% payout on disbursed loans.',
};

export default function RootLayout({ children }) {
  return <html lang="en"><body>{children}</body></html>;
}
