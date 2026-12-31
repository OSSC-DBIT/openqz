import { Mail } from 'lucide-react';
import { Link } from 'react-router';
import { ContactMail, LegalPage, List, Section } from './legal';

/* The rules for using OpenQZ. Bump VERSION and UPDATED when the text changes in a way that matters. */

const VERSION = '2026-12-31';
const UPDATED = '31 December 2026';

export default function TermsPage() {
  const mail = <ContactMail />;
  const privacy = (
    <Link to="/privacy" className="font-semibold text-brand-ink underline">
      Privacy Policy
    </Link>
  );
  return (
    <LegalPage
      title="Terms of Use"
      version={VERSION}
      updated={UPDATED}
      other={{ to: '/privacy', label: 'Privacy Policy' }}
      intro={
        <>
          <p>
            OpenQZ is the quiz and assignment platform of Don Bosco Institute of Technology (DBIT), Bangalore, built and run by the <b>Open Source Students Club (OSSC), DBIT</b>. These terms are the rules for using it. By signing in, or by joining a room or live game, you agree to them. How we handle your data is in the {privacy}.
          </p>
          <p className="mt-3">Questions: {mail}.</p>
        </>
      }
    >
      <Section id="who" title="1. Who may use OpenQZ">
        <List
          items={[
            'Students, faculty and staff of DBIT, with an account set up by the college office or an OpenQZ admin.',
            'Club organisers, to host rooms and live games for their club.',
            'Guests, only in live games and rooms whose host allows guests, with a nickname and no account.',
          ]}
        />
        <p>Your access ends when you leave DBIT or when the college no longer needs your account.</p>
      </Section>

      <Section id="account" title="2. Your account">
        <List
          items={[
            'Keep your password to yourself and do not let anyone else use your account. You are responsible for what is done with it.',
            'Do not sign in as someone else, or attempt a quiz for someone else.',
            'Tell your teacher or an admin at once if you think someone else has used your account.',
            'Accounts lock for a while after repeated wrong passwords; use "Forgot password" or ask an admin.',
          ]}
        />
      </Section>

      <Section id="fair" title="3. Fair quizzes and exams">
        <p>
          Quizzes and assignments on OpenQZ count towards your marks, so the college&apos;s rules on exam conduct apply to them. During an attempt OpenQZ checks that the exam stays fair:
        </p>
        <List
          items={[
            'leaving full screen, switching tabs or apps, going Back, reloading, opening the attempt on a second device, copying or pasting, right-clicking, a second screen and a small or split window are counted as warnings and shown to your teacher;',
            'when the warnings reach the limit the teacher set, your attempt is submitted by itself with the answers you gave; only your teacher can reopen it;',
            'each quiz or assignment can be attempted once;',
            'if your teacher turns on camera proctoring, you must keep the camera on; the checks run on your device and send only short notes, never video (see the Privacy Policy);',
            'if your teacher turns on protected questions, the questions are shown as protected video; a screenshot or recording may show black or only part of the question.',
          ]}
        />
        <p>
          A lost internet connection is never a warning: the quiz pauses and carries on when you are back online, but the timer keeps running. Warnings and the review score help your teacher decide; they do not prove cheating, and nothing on OpenQZ punishes anyone by itself. If you think a warning or an auto-submit was unfair, talk to your teacher.
        </p>
        <p>You must not:</p>
        <List
          items={[
            'share questions, answers or answer keys from a quiz while it is open, or help someone else during their attempt;',
            'use another person, device, website or tool to answer for you, unless your teacher allows it;',
            'try to get around the checks above, read answer keys early, or change your marks or anyone else\u2019s.',
          ]}
        />
      </Section>

      <Section id="use" title="4. Acceptable use">
        <p>Do not use OpenQZ to:</p>
        <List
          items={[
            'post anything abusive, hateful, obscene, threatening or illegal, including in nicknames, team names, answers and uploaded images;',
            'upload material you have no right to share;',
            'break into accounts, look for or attack weaknesses, overload the service or run automated tools against it;',
            'collect other people\u2019s personal details.',
          ]}
        />
        <p>
          Found a security problem? Please tell us at {mail} instead of using it; we are grateful for careful reports.
        </p>
      </Section>

      <Section id="content" title="5. Questions, answers and other content">
        <List
          items={[
            'Teachers and club organisers own the questions and activities they write, and are responsible for them. Questions imported from a Google Form or a spreadsheet must be ones they may use.',
            'Students own their answers. By submitting, you let your teachers and the college keep, mark and review them for teaching and college records.',
            'Questions are for the people they are shared with. Do not copy or publish another teacher\u2019s quiz without their permission.',
            'Admins and teachers may hide or remove content that breaks these terms.',
          ]}
        />
        <p>
          The OpenQZ software is open source (<a className="underline" href="https://github.com/OSSC-DBIT/openqz" target="_blank" rel="noreferrer">github.com/OSSC-DBIT/openqz</a>) under its own licence; these terms cover the service DBIT runs, not the code.
        </p>
      </Section>

      <Section id="availability" title="6. Availability">
        <p>
          OpenQZ is run by students for the college, without charge, and is provided as it is. We work to keep it running and your work safe, but we cannot promise it will always be available or free of mistakes. It may be down for updates or repairs, and features marked <b>Beta</b> are still being tried out. Teachers should keep their own copy of anything they cannot afford to lose, and use practice quizzes before relying on a new feature in an exam. If OpenQZ fails during an exam, your teacher and the college decide what happens next.
        </p>
      </Section>

      <Section id="suspend" title="7. Breaking these terms">
        <p>
          If you break these terms, an admin may limit or switch off your account, and the matter may be passed to your teacher, your department or the college, whose rules decide any further action. Cheating in an exam is handled under the college&apos;s rules on exam conduct.
        </p>
      </Section>

      <Section id="liability" title="8. Responsibility">
        <p>
          As far as the law allows, OSSC and DBIT are not responsible for losses caused by OpenQZ being unavailable, slow or wrong, or by how others use it. Nothing here takes away rights you have under Indian law.
        </p>
      </Section>

      <Section id="changes" title="9. Changes to these terms">
        <p>
          We may update these terms as OpenQZ changes. When we do, we change the version and date above. Using OpenQZ after a change means you accept the new terms.
        </p>
      </Section>

      <Section id="law" title="10. Law">
        <p>These terms follow the laws of India. Disputes are first raised with the DBIT administration, then, if needed, with the courts of Bangalore.</p>
      </Section>

      <Section id="contact" title="11. Contact">
        <p className="flex flex-wrap items-center gap-2">
          <Mail className="h-4 w-4 text-brand-ink" aria-hidden /> Open Source Students Club, Don Bosco Institute of Technology, Bangalore: {mail}
        </p>
      </Section>
    </LegalPage>
  );
}
