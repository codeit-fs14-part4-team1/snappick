import Link from 'next/link';
import styles from './Footer.module.css';

const GITHUB_URL = 'https://github.com/codeit-fs14-part4-team1/snappick';

// 모든 화면 하단 (로그인 여부와 관계없이). 개인정보처리방침은 누구나 쉽게 찾을 수 있게 여기서 연결한다
export default function Footer() {
  return (
    <footer className={styles.footer}>
      <div className={styles.inner}>
        <p className={styles.copy}>
          © 2026 SnapPick
          <a
            href={GITHUB_URL}
            target="_blank"
            rel="noopener noreferrer"
            className={styles.link}
          >
            GitHub
          </a>
        </p>
        <Link href="/privacy" className={`${styles.link} ${styles.privacy}`}>
          개인정보처리방침
        </Link>
      </div>
    </footer>
  );
}
