# Gettysburg Advisor five-minute class demo

Start from a blank conversation. Alex, a sample sophomore, will find courses, build a Spring 2027 schedule, resolve a clash, and leave with a draft to bring to an advising meeting. The prepared replies and tool activity replay locally using the bundled course snapshot.

## Before you present

- Open the [blank demo](https://course-advising-chatbot.us.reclaim.cloud/demo/class) in a full-size Chrome window. Keep the [completed walkthrough](https://course-advising-chatbot.us.reclaim.cloud/demo/class?scene=ready) in a second tab.
- Copy any text once. In the demo chat box, **⌘V** fills the next prepared question. Press **Enter** to send and wait for the reply to finish before pasting again. Reload the blank demo to reset.
- Start on the welcome screen. Keep this script on your phone or presenter screen. Time cues include room to click, point, and let the audience read.

For a local rehearsal, run this in the checkout and open [the local demo](http://127.0.0.1:5178/demo/class).

```sh
cd client
npm ci
npm run dev -- --host 127.0.0.1 --port 5178 --strictPort
```

## Five-minute script

Read the quoted lines. The italic lines tell you what to do on screen. Let the audience look after each calendar change.

### 0:00–0:35 · Introduce Alex

*Open on the welcome screen.*

> For this demo, I’m Alex, a sophomore trying to pick my spring classes. I’ve already filled out my profile, so the advisor knows my major and which classes I’ve taken. It can use that to tailor its answers as I go, from suggesting courses to helping me build a schedule.
>
> I’ve got three questions ready. We’ll start by looking at courses, then spend most of our time in the planner. That’s where our team spent a lot of time.

### 0:35–1:20 · Find courses

> I know I want something in CS and something in math. For the rest of the week, I’m open. Let me ask for a few ideas.

*Focus the chat box. Press **⌘V**, then **Enter**.*

```text
What should I take this spring if I want some CS, some math, and a class outside my major?
```

> Computer Organization and Linear Algebra both sound good. I’m curious about Psychology, though. Let me see what the class actually covers.

*Open **Introduction to Psychology**. Point to the description and scroll to the sections.*

> I can see what it counts toward and which sections are available. I’d rather take Psychology in the afternoon, so I’m going to try section D. The seat counts here come from our course snapshot.

### 1:20–2:00 · Add two courses by hand

*Close the card and open **Your plan**.*

> Here’s my week so far. Completely empty. I know I want Computer Organization, so I’ll hit the plus on that one.

*Click **+** on **CS 221**. Let the blocks appear.*

> There it is on Monday, Wednesday, and Friday. Notice Friday is a different time. Now I’ll add Linear Algebra.

*Click **+** on **MATH 212**. Point to Tuesday and Thursday.*

> Okay, those are the two I know I want. Now I need to see what else fits around them.

### 2:00–3:00 · Fill in the week

> I’m leaning toward Economics and that afternoon Psychology section. I’m also considering Philosophy, so I’ll keep it as a backup while I try this version of the week.

*Press **⌘V**, then **Enter**.*

```text
Build me a spring plan with CS 221, MATH 212, ECON 103, and PSYCH 101 section D. Keep PHIL 101 as a backup.
```

*Let the calendar fill in. Expand the activity summary once.*

> You can see what it did here. It checked my plan, looked up Psychology, put the courses on the week, and checked the meeting times.
>
> I’ve got four classes on the calendar. Philosophy is down here in Alternatives. If I change my mind, I know where to find it.

*Point to the warning, then to the two blocks.*

> Here’s the problem. Psychology and Computer Organization both start at 2:35 on Monday and Wednesday. I’d probably miss that just reading a list of times.

### 3:00–3:55 · Fix the clash

> I still want both classes. Psychology had a few sections when we opened the card, so let’s see if one of those fits.

*Click **PSYCH 101** in the reply and select **Ask about this course**. Point to the chip.*

> See Psychology above the chat box? Now I can just say “this course” and it knows what I mean.

*Press **⌘V**, then **Enter**.*

```text
Can you fix the clash with this course and show me the updated plan?
```

*Pause until the Psychology blocks move.*

> Look at Monday and Wednesday again. Computer Organization stayed where it was. Psychology is now on Tuesday and Thursday at ten, and the warning is gone. Philosophy is still there if I want a backup.
>
> This is what we wanted the planner to do. I can make my own choices, ask for help when I hit a problem, and see exactly what changed.

*If you miss the attachment, **⌘V** fills a version that names Psychology.*

### 3:55–4:25 · Try the backup

> Now that the week fits, I’m curious where Philosophy would go. Let’s try it for a second.

*In **Alternatives**, click **Add to your week** on PHIL 101. Give the audience a moment to see the new blocks.*

> It lands at nine on Monday, Wednesday, and Friday. If I click one of those blocks, I can pull up the section details.

*Open a Philosophy block, then close the details.*

> I think I’ll stick with the week I had. I’ll move Philosophy back to my backups.

*Click **Move to alternatives** on PHIL 101.*

### 4:25–5:00 · Take the plan to an advisor

> Okay, now I’ve got a draft I’d actually want to talk through with my advisor. I’ll hit **Summarize** so we can both look at the same thing.

*Click **Summarize**. Give the PDF preview a second to open, then point to **Download PDF**.*

> Here’s the week, the backup course, and my progress toward requirements. I could bring this to my meeting and say, “Here’s what I’m thinking for spring. Does this make sense for me?”

*If the preview is slow, finish with the same line while the completed calendar is on screen.*

## If you need to jump ahead

Switch to the [completed walkthrough](https://course-advising-chatbot.us.reclaim.cloud/demo/class?scene=ready). Point to Psychology in its new time slot and open the last activity entry to show the schedule check and section change.

## Intake during questions

If someone asks where personalization comes from, open **Set up profile** from the welcome screen in a separate demo tab. Point to Alex’s major and course history. The form is already filled for the sample student.

> This is where I tell the advisor what I’m studying and which classes I’ve taken. Once I’ve filled this out, it can use those details when I ask for help.
