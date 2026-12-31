# OpenQZ student guide

OpenQZ is where your faculty post quizzes, assignments, polls and flashcards. It works in any modern browser on your phone or laptop.

## At a glance

```mermaid
flowchart TD
    A([Sign in with email or Google]) --> B{First time?}
    B -- yes --> C[Set your own password]
    B -- no --> D[Home: your activities]
    C --> D
    D --> E{How did you get it?}
    E -- "assigned to your class" --> F[Press Start on the card]
    E -- "join code from a teacher or club" --> G[Enter the 6-digit code] --> F
    F --> Q[Read the checklist<br/>turn on Do Not Disturb, tick]
    Q --> H{Full screen required?}
    H -- yes --> I[Press Enter full screen]
    H -- "no, or iPhone" --> J
    I --> J[Answer one question at a time]
    J -. "internet drops" .-> R[Quiz paused<br/>answers kept, carries on by itself] -.-> J
    J --> K{Left the quiz?<br/>tab switch, Back, reload, exit full screen, a call}
    K -- yes --> L[Warning counted]
    L --> M{Limit reached?}
    M -- no --> J
    M -- yes --> N[Auto-submitted<br/>ask your teacher to unblock]
    K -- no --> O[Submit]
    O --> P[Review: marks obtained and answers<br/>when your teacher allows]
```

## 1. Sign in

Use **Google Chrome**, **Safari** or **Microsoft Edge**. In any other browser (Firefox, Opera, Samsung Internet, or a link opened inside WhatsApp or Instagram) the sign-in page asks you to switch and shows the address to copy.

1. Open the OpenQZ address your college gave you (for example `https://openqz.dbit.co.in`). Visitors see the landing page; choose **Login** in the top navigation to reach the sign-in screen.
2. Sign in with your **email** and the **temporary password** from the slip your class teacher gave you. Or tap **Continue with Google** if your Google account uses the same email. Before **Sign in** or **Continue with Google**, tick **I have read and agree to the Privacy Policy** (the link opens it); signing in needs it, and the date you agreed is saved with your account. The rules for using OpenQZ are in the **Terms of Use** (`/terms`, linked under the sign-in box).
3. The first time you use the temporary password, OpenQZ asks you to **choose your own password**: at least 8 characters, with upper and lower case letters and a digit.
4. Use the eye button next to a password field to show or hide what you typed; the field starts hidden.

> Signed in with Google before using the slip? The temporary password is cancelled for your safety. Keep using Google, or ask your teacher to reset your password if you want one.

**Forgot your password?** Tap **Forgot your password?** on the sign-in page (if your college has turned on email). You get a link that works once, for 30 minutes. Otherwise ask your class teacher or the OpenQZ admin to reset it.

After 5 wrong passwords your account locks for 15 minutes.

**Have a join code?** The sign-in page has a **Have a join code?** box: type the 6-digit code from the host's screen, or tap **Scan QR code** and point the camera at it. A live game opens at once (as a guest you only pick a nickname, when the host allows guests). For a room, sign in first and you go straight to it.

## 2. Install it like an app (optional)

A few seconds after you open OpenQZ, an **Install OpenQZ** card may appear at the bottom of the screen (never during a quiz or a live game).

- **Android, or Chrome and Edge on a computer:** tap **Install** on the card. No card? Browser menu, then **Install app** or **Add to Home screen**.
- **iPhone and iPad (Safari):** the card shows the two steps: tap **Share**, then **Add to Home Screen**.
- **Not now** hides the card on that device for two weeks.

The installed app opens on the sign-in page, full screen, with the OpenQZ icon. Press and hold the icon for shortcuts to **Join with a code** and **Join a live game**.

## 3. Your activities

The home page has two tabs:

| Tab | Shows |
| --- | --- |
| **Pending** | Work you still have to do, with its deadline and time limit. |
| **Completed** | Work you have submitted, with your marks once your teacher shows them. |

Buttons on each card:

- **Start**: begin the activity. If your teacher wrote **instructions**, you read them first and then press **Start now**.
- **Not started yet**: the activity is assigned but opens later. The card shows the opening time and the Start button appears by itself when it opens (you also get an email, if your college has email set up).
- **Instructions**: read your teacher's note again before you start.
- **Resume**: continue an attempt you left. Your answers were saved.
- **Review**: see your answers and marks after submitting.

A **late** badge means the deadline has passed but your teacher still accepts late work.

### Join with a code

Teachers and clubs (for example a tech fest quiz) can host a **room** and share a **6-digit code**, a link or a QR code. Anyone signed in to OpenQZ can join, even if it is not your class.

1. On the home page, type the code in **Got a join code?** and press **Join**. Or press **Join** at the top, or open the link / scan the QR code.
2. Check the title, the host and any **instructions** on the card. A club's room also asks for **your name or team name** (it starts with your own name); it is what the club's leaderboard shows, and two players in one room cannot use the same one. Then press **Join and start**.
3. The activity now also appears under **Pending** and **Completed** like any other.

A club's activities count in **points** instead of marks: the same idea, another word.

"No activity with that code" means a digit is wrong or the host made a new code. "Not accepting players" means the host has stopped new joins; ask them to allow joins again.

## 4. Taking a quiz

- You see **one question at a time**, with coloured answer tiles.
- **Tap a tile** to answer. On a keyboard, press **1 to 8** to pick a tile and **Enter** for the next question.
- **Multi-select:** tap every correct tile, then **Submit answer** (or **Next**).
- **Fill in the blanks:** type in each box. Small spelling differences in case and spacing are fine.
- **Justify your answer:** pick a tile, then explain why in the box.
- **Open ended:** type your answer. Your teacher marks it later.

**Timers**

- A **countdown** at the top shows the time left for the whole quiz (shown when under 3 hours).
- A **green bar** under it is the time left for this question. When it runs out, the question locks and the quiz moves on.
- Questions with a timer **cannot be revisited**. Answer in order.
- When the quiz time runs out, your answers are **submitted automatically**.

**Answers save automatically.** If the internet drops, the quiz **pauses**: a "Connection lost: quiz paused" screen hides the question, and your answers so far stay on your phone. Do not reload or close the page. When the connection is back, the answers are sent and the quiz carries on by itself. A dropped connection is **not** a warning, but the quiz timer keeps running. If your phone dies, sign in again and press **Resume**.

**Right or wrong straight away:** if your teacher turned this on, you see whether you were right (and an explanation) as soon as you answer, and that answer can no longer change.

When you are done, press **Finish** (or **Submit** at the top), then **Submit** again to confirm. "Submitting your answers..." shows while it is sent; keep the page open. If it cannot be sent, the reason appears in the same box with **Try again**. You cannot change answers after that.

## 5. Quiz rules (please read)

**Before every new quiz** a checklist opens when you press **Start** (or **Join and start**):

- use Google Chrome, Microsoft Edge or Safari, on a steady connection, with your battery charged;
- close other apps and tabs;
- **turn on Do Not Disturb** and silence calls, including WhatsApp calls. The checklist shows the steps for your phone (Android or iPhone) or computer. A website cannot turn Do Not Disturb on, or see whether it is on, so you answer **Is Do Not Disturb on, with calls silenced?** yourself;
- your teacher's own instructions, if any.

You can start only after answering **Yes, it is on** and ticking **I have read these instructions**. Your answer is saved with your attempt and your teacher sees it next to any warnings. A call or notification that covers the quiz counts as leaving it, so silence them first. Resuming a quiz you already started does not show the checklist again.

**A second screen** (a monitor plugged into your laptop) must be disconnected before you can start.

**Protected questions.** Some quizzes show each question and its options as a protected picture, and the answer tiles say only **A, B, C**: pick the letter of your answer from the picture. On most Android phones screenshots of the question come out black; on other devices the picture may flicker slightly, which is normal. If you leave the quiz window the question is covered until you come back. If the question area stays blank, tap **Question not showing? Tap here** under it. If you use a screen reader, ask your teacher for **plain text** before you start.

**Camera quizzes.** When your teacher turns on camera proctoring, the checklist has a **Camera check**: press **Turn on the camera**, allow it when the browser asks, and look at the screen for a few seconds until it says **Ready: the camera can see you**. Only then can you start. The first time can take a minute (the checks, about 30 MB, are downloaded once). The checks run **on your device only**: no video or photo is sent or saved; your teacher sees short notes such as "phone in view". Sit facing a light with your face in the middle of the picture, and keep the camera on until you submit. A small picture of yourself stays in the corner of the quiz. If the camera stops, or after a reload, the questions are hidden until you press **Turn on the camera** again (the timer keeps running). If your browser blocked the camera, allow it from the camera icon in the address bar.

Most quizzes need **full screen**. Press **Enter full screen** when asked; the questions appear once you are in full screen. (On iPhone this step is skipped.)

While a quiz is open, OpenQZ notices if you:

- switch to another tab or app, or lock your screen,
- press **Back**,
- reload or close the page,
- leave full screen,
- open the same quiz in a second tab or on a second device,
- get a call (WhatsApp or phone) that covers the quiz,
- copy, paste or right-click (these are blocked too),
- connect a second screen,
- make the quiz window small: split screen, a floating window, or a browser window that is not full size,
- in a camera quiz: show a **phone** to the camera, have **another person** in view, or turn the camera off.

Each time, you get a **warning** (for example "Warning 1 of 3"). After the number of warnings your teacher allows, **your quiz is submitted automatically** with the answers you have so far. Your teacher sees every warning.

Notifications that pop up briefly are ignored. Opening another app is not. In a camera quiz, looking down or away, leaving the camera's view and talking are not warnings, but your teacher sees them and may ask you about them.

If your quiz was submitted because of warnings and it was a mistake, tell your teacher. They can **unblock** you: keep the results page open and a **Continue the quiz** button appears, or press **Resume** on your home page. Your answers are kept and your warnings start again from 0.

## 5b. Live games

In a live game the **question is on the big screen** and your phone shows only the coloured answers.

1. Open `.../live` (or type the code in **Enter a join code** on your home page, or scan the QR code).
2. Enter the 6-digit code. If you are signed in you join with your name; at open events you can join as a guest with a nickname. In a club's game everyone picks a **name or team name** (signed in, it starts with your own name).
3. Wait for **You're in!**. The host's **instructions** (rules) appear under it while you wait. When the host starts, you get a 3-second "get ready", then tap your answer before the timer runs out. For "pick all that apply" questions, tap the answers and press **Submit**.
4. After each question your phone turns green (**Correct!** with your points) or red. In a teacher's game, faster correct answers earn more points. In a club's game you earn the points the club set for the question, and when the club chose the speed option, a faster answer keeps more of them (all of them at once, half at the last second).
5. At the end you see your place and the top three.

## 6. Results and review

Open **Completed**, then **Review**:

- your **marks obtained** and **accuracy** (if your teacher has released marks),
- each question with your answer, the correct answer and the explanation (if your teacher allows it),
- marks per criterion and your teacher's feedback for written answers.

"Being graded" means your teacher has not marked a written answer yet.

## 7. Flashcards

Tap the card to flip it. Use **Next** and **Previous**, and **Done** at the end.

## 8. Help

- Problems signing in: your class teacher or the OpenQZ admin.
- Something looks broken: tell your teacher what you did and what you saw (a screenshot helps).
