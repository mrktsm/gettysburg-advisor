# Gettysburg Advisor five-minute class demo

Play Alex, an incoming first-year who starts without a major or a schedule. Use Alex’s interest in politics and math to go from a broad question to a full four-course spring week. The prepared replies replay locally using the bundled Spring 2027 snapshot.

## Before you present

- Open the [blank demo](https://course-advising-chatbot.us.reclaim.cloud/demo/class) in a full-size browser window. Keep the [completed walkthrough](https://course-advising-chatbot.us.reclaim.cloud/demo/class?scene=ready) in a second tab.
- **Type the questions yourself.** The demo answers in order no matter what you type, so typos or different wording still get the right reply. Wait for each reply to finish before sending the next one. If you stop a reply early, the next message repeats that step.
- If you’d rather not type, **⌘V** in the chat box fills in the next question for you (copy any text first).
- Reload the blank demo to start over.

For a local rehearsal, run this in the checkout and open [the local demo](http://127.0.0.1:5178/demo/class) (any free port works).

```sh
cd client
npm ci
npm run dev -- --host 127.0.0.1 --port 5178 --strictPort
```

## Five-minute script

The quoted lines are what you say. Say what you’re doing as you do it, so the room can follow your hands. The code boxes are suggested wording for what you type. Anything close is fine.

### 0:00–0:40 · Start with an open question

*Open on the welcome screen.*

> For this demo, I’m Alex. I’m a first-year, I haven’t picked a major, and I honestly don’t know where to start with my spring classes. So let’s just ask.

*Click the chat box and type:*

```text
I’m new here. What should I take?
```

> I’ll send that.

*Press **Enter**.*

### 0:40–1:20 · Give the advisor something to work with

*As the activity line appears:*

> You can see it working here. It’s checking which semester we’re in and reading through the catalog before it answers.

*When the reply finishes:*

> And instead of just throwing a list at me, it asks what I’m interested in. That’s what a good advisor would do. So I’ll tell it. I’m curious about political science, and I took math in high school too.

*Type and press **Enter**:*

```text
Maybe Political Science. I took math in high school too.
```

> Now it’s running two separate searches, one for math and one for politics.

*Wait for the course list.*

### 1:20–2:15 · Ask about a course that catches your eye

> Okay. American Government makes sense. But **Mathematical Ideas** caught my eye, and I don’t really know what that title means.

*Click the highlighted **Mathematical Ideas** in the reply.*

> Every course it mentions is clickable. I’ll click Mathematical Ideas to see the details.

*Click **Ask about this course**. Point to the chip above the chat box.*

> And I’ll attach it to my question. See this chip? Now it knows exactly which course I mean, so I don’t have to type the full name.

*Type and press **Enter**:*

```text
What is this course about? And does it count towards anything?
```

> It’s looking the course up and checking the catalog.

*When the course card appears:*

> Voting power. I wouldn’t have guessed you’d study that in a math class, but it connects the two things I mentioned. And here on the card I can see it counts for Formal Science and Quantitative Reasoning. So now I have an actual reason to take it.

*⚠️ Don’t click **+** on this card. If Mathematical Ideas goes on the plan before American Government, the planner automatically picks the American Government section that fits, and there’s no clash to fix later.*

### 2:15–3:25 · Put your picks on the week

> I’ve got two classes I actually want. Now I want to see them on a real week. So I’m opening the planner.

*Click **Your plan**.*

> This is my plan for spring. It’s empty right now. I’ll go back to the course list and add my picks.

*Scroll up to the first recommendations. Click **+** on **American Government** first. Order matters: Government first, then Math, or the clash won’t appear.*

> I’m adding American Government with the plus button.

*Click **+** on **Mathematical Ideas**.*

> And Mathematical Ideas.

*Use **Add as an alternative** on **International Relations**.*

> International Relations still sounds interesting, so I’ll keep it as a backup. It goes under Alternatives, not on my week.

*Point to Monday and Wednesday on the calendar.*

> But look at Monday and Wednesday. They’re at the exact same time, and the planner flags the clash. I want both, so I’ll ask if there’s a way to fix it.

### 3:25–4:05 · Compare the sections and fix the clash

*Click the chat box. Type and press **Enter**:*

```text
Is there a way to fix the overlap in my plan?
```

> It’s pulling up my plan and checking both sections against my week.

*If **Checked your schedule** has collapsed, click it open.*

> So Mathematical Ideas only has the one section, but American Government has a section B on Tuesday and Thursday mornings. An early class is fine if it means I keep both. And notice it asked me first before changing anything. I’ll tell it to go ahead.

*Type and press **Enter**:*

```text
Yes, switch it to section B.
```

*Point to the calendar as American Government moves.*

> Watch the calendar. American Government just moved to Tuesday and Thursday, the math class stayed put, and the clash is gone. It changed my plan for me.

### 4:05–4:40 · Fill out the semester

> Two classes isn’t a full semester, though. I need four. And I don’t want random classes. I want ones that count for something and don’t break the week I just fixed. So I’ll tell it that.

*Type and press **Enter**:*

```text
I still need two more classes. What would count toward my requirements and fit my week?
```

*Point to the activity rows as they appear.*

> Now it’s really doing the work. It checks my plan, reads the curriculum requirements, searches English and Economics, then checks for time conflicts.

*Point to the two courses landing on the calendar.*

> And there they go, straight onto my week. A writing class and Macroeconomics, one for each first-year requirement I still had open. Four classes, no overlaps. It even told me Macro has an evening lab I need to pick.

### 4:40–5:00 · Leave with a draft

> Last thing. I want something I can bring to my advisor, so I’ll click Summarize.

*Click **Summarize**. Point to **Download PDF** once the preview opens.*

> So in about five minutes I went from “I’m new here, what should I take?” to a full spring schedule. And now I can walk into my advisor’s office and say, “Here’s what I’m thinking. What do you think?”

## If you need to jump ahead

Open the [completed walkthrough](https://course-advising-chatbot.us.reclaim.cloud/demo/class?scene=ready). Point to the four courses on the week, American Government in section B, and International Relations in Alternatives. Open **Summarize** to finish.

## Intake during questions

Open **Set up profile** from the welcome screen in a separate demo tab if someone asks where the advisor gets its context. Alex’s profile shows that an incoming student can start without a major or course history.
