import type { Metadata } from 'next';
import PageContainer from '@/components/layout/PageContainer';
import styles from './page.module.css';

export const metadata: Metadata = {
  title: '개인정보처리방침 | SnapPick',
  description: 'SnapPick 개인정보처리방침',
};

const EFFECTIVE_DATE = '2026년 12월 1일';
const PRIVACY_OFFICER = { name: '이서라', email: 'shoooongs@gmail.com' };

// 로그인 없이 누구나 볼 수 있는 정적 페이지 (소셜 로그인 심사 제출용 URL: /privacy)
// 국외 이전은 「개인정보 보호법」 제28조의8 제1항 제3호(처리방침 공개)에 따른다. 7항 표에 같은 조 제2항 각 호 사항을 모두 적는다
export default function PrivacyPage() {
  const officerEmail = (
    <a href={`mailto:${PRIVACY_OFFICER.email}`}>{PRIVACY_OFFICER.email}</a>
  );

  return (
    <PageContainer className={styles.page}>
      <article className={styles.article}>
        <header className={styles.header}>
          <h1 className={styles.title}>개인정보처리방침</h1>
          <p className={styles.meta}>시행일: {EFFECTIVE_DATE}</p>
          <p>
            SnapPick은 학습 및 포트폴리오 목적으로 제작된 팀 프로젝트입니다.
            작가·견적·예약 등 시연 데이터는 가상의 목데이터이며, 촬영 예약과
            결제 기능은 테스트 목적으로 제공됩니다. 실제 촬영 계약이나 금전
            결제는 이루어지지 않습니다.
          </p>
          <p>
            서비스 이용 과정에서 처리하는 실제 이용자의 개인정보는 다음과 같이
            관리합니다.
          </p>
        </header>

        <section className={styles.section}>
          <h2>1. 개인정보의 처리 목적</h2>
          <ul>
            <li>회원가입, 회원 식별 및 계정 관리</li>
            <li>이메일·비밀번호 또는 소셜 계정을 이용한 로그인</li>
            <li>로그인 상태 유지 및 인증 처리</li>
            <li>작가 탐색·견적·예약·채팅·리뷰 등 서비스 기능 제공</li>
            <li>좋아요 기록을 바탕으로 한 AI 맞춤 추천</li>
            <li>회원정보 및 서비스 이용 관련 문의 처리</li>
            <li>회원 탈퇴와 개인정보 관련 권리 행사 요청 처리</li>
            <li>서비스 안정성 확보 및 오류 확인</li>
          </ul>
        </section>

        <section className={styles.section}>
          <h2>2. 처리하는 개인정보 항목</h2>
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th scope="col">구분</th>
                  <th scope="col">처리 항목</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>이메일 회원가입</td>
                  <td>이메일, 비밀번호, 닉네임</td>
                </tr>
                <tr>
                  <td>소셜 로그인</td>
                  <td>
                    로그인 제공자 구분, 제공자의 사용자 식별값, 이메일, 닉네임
                  </td>
                </tr>
                <tr>
                  <td>로그인 유지</td>
                  <td>인증 및 로그인 상태 유지를 위한 쿠키</td>
                </tr>
                <tr>
                  <td>서비스 이용 기록</td>
                  <td>좋아요·저장 기록, 견적·예약·리뷰 등 이용 기록</td>
                </tr>
                <tr>
                  <td>이용자가 입력한 정보</td>
                  <td>
                    프로필 이미지, 채팅 메시지, 견적·예약 정보(촬영 일시·장소),
                    리뷰
                  </td>
                </tr>
                <tr>
                  <td>작가 회원</td>
                  <td>소개, 경력, 프로필 이미지, 업로드한 포트폴리오 사진</td>
                </tr>
                <tr>
                  <td>서비스 접속</td>
                  <td>접속 IP, 브라우저 정보, 접속 일시 등 접속 기록</td>
                </tr>
                <tr>
                  <td>이메일 문의</td>
                  <td>문의자의 이메일 주소 및 문의에 포함된 개인정보</td>
                </tr>
              </tbody>
            </table>
          </div>
          <p className={styles.note}>
            이메일 회원가입 시 비밀번호는 복호화할 수 없는 해시값으로
            저장합니다.
          </p>
          <p>
            소셜 로그인은 Google·카카오·네이버를 통해 제공됩니다. 이메일과
            닉네임은 제공자의 동의 정책 및 정보 제공 여부에 따라 수집되지 않을
            수 있습니다. 소셜 계정의 비밀번호는 수집하지 않습니다.
          </p>
          <p>
            Google·카카오·네이버 계정을 통해 받은 정보는 로그인과 회원 식별에만
            사용하며, 광고에 사용하거나 제3자에게 판매·이전하지 않습니다.
          </p>
          <p>
            서비스에 표시되는 가상의 작가·견적·예약·리뷰 등 목데이터는 실제
            이용자로부터 수집하는 개인정보 항목에 포함되지 않습니다.
          </p>
          <p>SnapPick은 만 14세 미만 아동의 회원가입을 받지 않습니다.</p>
        </section>

        <section className={styles.section}>
          <h2>3. 개인정보의 수집 방법</h2>
          <ul>
            <li>이용자가 회원가입 및 서비스 이용 화면에서 직접 입력</li>
            <li>이용자가 소셜 로그인을 진행할 때 해당 제공자로부터 전달받음</li>
            <li>인증 및 로그인 과정에서 쿠키 생성·처리</li>
            <li>
              서비스 이용 및 접속 시 이용 기록과 접속 기록이 자동으로 생성
            </li>
            <li>이용자가 이메일로 문의하거나 개인정보 관련 요청을 제출</li>
          </ul>
        </section>

        <section className={styles.section}>
          <h2>4. 개인정보의 보유 및 이용 기간</h2>
          <p>
            회원정보와 서비스 이용 기록은 회원 탈퇴 시까지 보관합니다. AI 맞춤
            추천을 위해 만든 취향 정보는 회원별로 최근 10개까지만 보관하고,
            오래된 것부터 삭제합니다.
          </p>
          <p>
            이용자가 회원 탈퇴 또는 개인정보 삭제를 요청하면 본인 확인 후 지체
            없이 삭제합니다. 다만 법령에 따른 보존 의무가 있는 경우에는 해당
            정보를 필요한 기간 동안 별도로 보관합니다.
          </p>
          <p>
            문의에 포함된 개인정보는 문의 처리 목적을 달성하면 지체 없이
            삭제합니다.
          </p>
          <p>
            서버 기록은 7일, 웹 호스팅 접속 기록은 1시간 보관한 뒤 자동으로
            삭제합니다.
          </p>
          <p>
            프로젝트 운영을 종료하는 경우에는 개인정보 삭제 일정과 문의 방법을
            서비스 내에서 안내하고, 불필요해진 개인정보를 지체 없이 파기합니다.
          </p>
        </section>

        <section className={styles.section}>
          <h2>5. 개인정보의 제3자 제공</h2>
          <p>
            SnapPick은 이용자의 개인정보를 판매하거나 광고 목적으로 제공하지
            않습니다.
          </p>
          <p>
            이용자가 작가 회원에게 견적을 요청하거나 촬영을 예약하면, 진행을
            위해 해당 작가 회원에게 닉네임, 촬영 일시와 장소, 견적·예약 내용이
            표시됩니다.
          </p>
          <p>
            그 밖에는 고지한 처리 목적 범위에서 사용하며, 별도 동의 또는 법령상
            근거가 있는 경우를 제외하고 제3자에게 제공하지 않습니다. 서비스
            운영을 위한 개인정보 처리위탁 및 국외 이전 사항은 아래 항목에서
            안내합니다.
          </p>
        </section>

        <section className={styles.section}>
          <h2>6. 개인정보 처리의 위탁 및 국외 이전</h2>
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th scope="col">수탁자</th>
                  <th scope="col">위탁 업무</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>Amazon Web Services Korea LLC</td>
                  <td>
                    서버 및 데이터베이스 인프라 제공, 회원정보·이용 기록·업로드
                    이미지 보관, 서버 기록 보관
                  </td>
                </tr>
                <tr>
                  <td>OpenAI OpCo, LLC</td>
                  <td>사진 특징 분석, 리뷰 요약, 좋아요 기반 취향 분석</td>
                </tr>
                <tr>
                  <td>Vercel Inc.</td>
                  <td>웹 화면 호스팅</td>
                </tr>
              </tbody>
            </table>
          </div>
          <p className={styles.note}>
            SnapPick은 관련 법령에 따라 위탁 업무에서 개인정보가 안전하게
            처리되도록 필요한 조치를 이행합니다.
          </p>

          {/* 「개인정보 보호법」 제28조의8 제2항 각 호: 항목 · 국가 · 시기 · 방법 · 받는 자 연락처 · 목적 · 기간 · 거부 방법 */}
          <h3>국외에서 처리되는 경우</h3>
          <p>
            아래 업체는 해외에 있는 서버에서 개인정보를
            처리·보관합니다(「개인정보 보호법」 제28조의8 제1항 제3호). 모두
            암호화된 통신으로 전송합니다.
          </p>
          <dl className={styles.transfers}>
            <dt>
              Amazon Web Services Korea LLC{' '}
              <span>(서울특별시 강남구 테헤란로 231, East Tower 12층)</span>
            </dt>
            <dd>
              호주(시드니 리전)에서 회원정보, 이용 기록, 입력 정보, 업로드
              이미지, 서버 기록을 보관합니다.
            </dd>
            <dd>
              회원가입·로그인·서비스 이용 시 이전되며, 제4항의 기간 동안
              보관합니다.
            </dd>

            <dt>
              OpenAI OpCo, LLC <span>(privacy@openai.com)</span>
            </dt>
            <dd>
              미국 등에서 작가 회원이 올린 사진, 리뷰 내용(연락처 가림),
              좋아요한 사진의 특징 정보를 분석합니다.
            </dd>
            <dd>
              사진 업로드, 리뷰 요약, 추천 피드 새로고침 시 이전되며, 최대 30일
              후 삭제되고 모델 학습에 쓰이지 않습니다.
            </dd>

            <dt>
              Vercel Inc. <span>(privacy@vercel.com)</span>
            </dt>
            <dd>
              미국 등에서 웹 화면을 제공하며, 서비스 접속 시 접속 기록(접속 IP,
              브라우저 정보, 접속 일시)을 1시간 보관합니다.
            </dd>
          </dl>
          <p>
            <strong>거부 방법</strong>: 회원가입을 하지 않거나 개인정보
            보호책임자에게 탈퇴를 요청하면 됩니다. 이 경우 회원 기능과 AI 맞춤
            추천을 이용할 수 없습니다.
          </p>
        </section>

        <section className={styles.section}>
          <h2>7. AI 맞춤 추천</h2>
          <p>
            SnapPick은 회원이 좋아요한 사진을 AI로 분석해 취향에 맞는 사진을
            먼저 보여 줍니다. 추천 순서에는 작가의 활동과 리뷰 정보도 함께
            반영됩니다.
          </p>
          <p>
            분석에는 사진의 특징 정보만 사용하며, 이름·이메일 등 회원을 식별하는
            정보는 AI 업체에 보내지 않습니다. 새로 누른 좋아요는 피드를
            새로고침하면 반영됩니다.
          </p>
          <p>
            맞춤 추천을 원하지 않으면 정렬을 최신순이나 인기순으로 바꿔 이용할
            수 있습니다.
          </p>
        </section>

        <section className={styles.section}>
          <h2>8. 테스트 기능 및 결제 안내</h2>
          <p>
            작가 탐색, 견적, 예약, 리뷰 등 시연 기능에는 가상의 목데이터를
            사용합니다.
          </p>
          <p>
            결제 기능은 토스페이먼츠의 테스트 환경을 이용하며, 실제 금액이
            청구되거나 출금되지 않습니다. 결제창에 입력하는 정보는
            토스페이먼츠가 직접 처리하며, SnapPick은 주문번호·금액·결제 결과만
            저장합니다. 테스트 결제는 실제 촬영 계약이나 상품 구매를 의미하지
            않습니다.
          </p>
          <p>
            테스트 과정에서는 불필요한 실제 개인정보나 타인의 개인정보를
            입력하지 않도록 해 주세요. 작가 회원이 업로드한 사진은 AI 분석에
            사용될 수 있으니, 본인이나 타인의 얼굴 등 실제 개인정보가 담긴
            사진은 올리지 않도록 해 주세요.
          </p>
        </section>

        <section className={styles.section}>
          <h2>9. 개인정보의 파기 절차 및 방법</h2>
          <p>
            SnapPick은 처리 목적을 달성하거나 보유할 필요가 없어진 개인정보를
            확인하여 지체 없이 파기합니다.
          </p>
          <ul>
            <li>전자 파일은 복구하거나 재생할 수 없도록 삭제합니다.</li>
            <li>
              법령에 따라 보관해야 하는 정보는 다른 개인정보와 분리하여
              보관하고, 보존 기간이 끝나면 파기합니다.
            </li>
          </ul>
        </section>

        <section className={styles.section}>
          <h2>10. 이용자의 권리와 행사 방법</h2>
          <p>
            이용자는 자신의 개인정보에 대해 열람, 정정·삭제, 처리 정지 및 동의
            철회를 요청할 수 있습니다.
          </p>
          <p>
            현재 서비스에서는 화면 내 회원 탈퇴 기능을 제공하지 않습니다.{' '}
            <strong>
              회원 탈퇴 및 개인정보 삭제는 아래 이메일로 요청해 주세요.
            </strong>
          </p>
          <ul>
            <li>담당자: {PRIVACY_OFFICER.name}</li>
            <li>이메일: {officerEmail}</li>
          </ul>
          <p className={styles.note}>
            SnapPick은 요청자의 본인 여부를 확인한 후 관련 법령에 따라 처리하고,
            처리 결과를 안내합니다. 요청이 법령에 따라 제한되는 경우에는 해당
            사유를 안내합니다.
          </p>
          <p>
            본인 확인을 위해 필요한 최소한의 정보만 확인하며, 문의 과정에서
            비밀번호를 요청하지 않습니다.
          </p>
        </section>

        <section className={styles.section}>
          <h2>11. 개인정보의 안전성 확보 조치</h2>
          <ul>
            <li>비밀번호를 복호화할 수 없는 해시 방식으로 저장</li>
            <li>HTTPS를 통한 통신 암호화</li>
            <li>AI 업체에 보내는 리뷰 내용의 연락처 가림 처리</li>
            <li>운영에 필요한 팀원으로 개인정보 접근 범위 제한</li>
            <li>서버 인증정보 및 비밀키에 대한 접근 관리</li>
          </ul>
        </section>

        <section className={styles.section}>
          <h2>12. 쿠키의 사용 및 거부</h2>
          <p>
            SnapPick은 이용자 인증 및 로그인 상태 유지를 위해 쿠키를 사용합니다.
          </p>
          <p>
            이용자는 브라우저 설정에서 쿠키 저장을 거부하거나 저장된 쿠키를
            삭제할 수 있습니다. 쿠키 사용을 제한하면 로그인 및 로그인 유지
            기능이 정상적으로 동작하지 않을 수 있습니다.
          </p>
        </section>

        <section className={styles.section}>
          <h2>13. 개인정보 보호책임자</h2>
          <p>
            개인정보 관련 문의, 불만 처리, 회원 탈퇴 및 권리 행사는 아래
            담당자에게 연락해 주세요.
          </p>
          <ul>
            <li>성명: {PRIVACY_OFFICER.name}</li>
            <li>이메일: {officerEmail}</li>
          </ul>
          <p className={styles.note}>
            개인정보 침해에 대한 신고나 상담은 개인정보침해신고센터(국번 없이
            118), 개인정보분쟁조정위원회(1833-6972)에도 문의할 수 있습니다.
          </p>
        </section>

        <section className={styles.section}>
          <h2>14. 개인정보처리방침의 변경</h2>
          <p>이 개인정보처리방침은 {EFFECTIVE_DATE}부터 적용됩니다.</p>
          <p>
            처리하는 개인정보, 이용 목적 또는 보관 정책 등이 변경되면 변경
            내용과 시행일을 서비스 내에서 안내합니다. 별도 동의가 필요한
            경우에는 관련 법령에 따라 동의를 받습니다.
          </p>
        </section>
      </article>
    </PageContainer>
  );
}
