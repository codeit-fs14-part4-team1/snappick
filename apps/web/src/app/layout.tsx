import Providers from './providers';
import type { Metadata } from 'next';
import localFont from 'next/font/local';
import './globals.css';
import AuthHeader from '@/features/auth/components/AuthHeader';
import Footer from '@/components/layout/Footer';

// Pretendard 가변 글꼴 (weight 범위를 적어야 WebKit에서 굵기가 제대로 그려짐)
const pretendard = localFont({
  src: './fonts/PretendardVariable.woff2',
  weight: '45 920',
  display: 'swap',
  variable: '--font-pretendard',
});

export const metadata: Metadata = {
  title: 'SnapPick',
  description:
    '원하는 사진 스타일을 탐색하고 사진작가와 연결되는 이미지 기반 스냅 촬영 매칭 서비스',
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="ko" className={pretendard.variable}>
      <body>
        <Providers>
          <AuthHeader />
          <main id="main-content">{children}</main>
          <Footer />
        </Providers>
      </body>
    </html>
  );
}
