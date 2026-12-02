# Gettysburg Advisor five-minute class demo

Play Alex, an incoming first-year who starts without a major or a schedule. Use Alex’s interest in politics and math to go from a broad question to two specific courses, then check whether they fit together. The prepared replies replay locally using the bundled Spring 2027 snapshot.

## Before you present

- Open the [blank demo](https://course-advising-chatbot.us.reclaim.cloud/demo/class) in a full-size Chrome window. Keep the [completed walkthrough](https://course-advising-chatbot.us.reclaim.cloud/demo/class?scene=ready) in a second tab.
- Copy any text once. In the demo chat box, **⌘V** fills the next prepared question. Press **Enter** to send it and let the reply finish before pasting again. Reload the blank demo to reset.

For a local rehearsal, run this in the checkout and open [the local demo](http://127.0.0.1:5178/demo/class).

```sh
cd client
npm ci
npm run dev -- --host 127.0.0.1 --port 5178 --strictPort
```

## Five-minute script

### 0:00–0:40 · Start with an open question

*Open on the welcome screen.*

> For this demo, I’m Alex. I’m a first-year, I haven’t picked a major, and I don’t really know where to start with my spring classes. So I’ll ask the same thing I’d ask if I were just coming here as a student.

*Focus the chat box. Press **⌘V**, then **Enter**.*

```text
I’m new here. What should I take?
```

### 0:40–1:20 · Give the advisor something to work with

*Let the tool activity show the semester check and the catalog lookup. Then point to the advisor’s follow-up.*

> It’s asking what I liked before it gives me a list. I don’t have a major in mind, but I’m curious about politics, and math was one of my stronger subjects in high school. Let’s see where that takes us.

*Press **⌘V**, then **Enter**.*

```text
Maybe political science. I liked math in high school.
```

*While it works, point to the separate math and politics searches. Then wait for the course list.*

### 1:20–2:15 · Ask about a course that catches your eye

> Okay, there’s American Government, which makes sense. But **Mathematical Ideas** caught my eye. I don’t really know what that title means. Let’s ask the advisor what you actually do in that class.

*Click the highlighted **Mathematical Ideas** in the reply, then select **Ask about this course**. Point to the attached course chip. Press **⌘V**, then **Enter**.*

```text
What’s this course about? Does it count toward anything?
```

*Let the course lookup and catalog search play out. Point to the course card as it appears.*

*Without the attachment, paste fills “What’s Mathematical Ideas? Does it count toward anything?”*

> Voting power. I wouldn’t have thought of that as something you’d study in a math class, but it actually connects the two things I’m interested in. And here I can see the Gettysburg Curriculum tags, Formal Science and Quantitative Reasoning. Now I have a reason to pick this class.

### 2:15–3:25 · Put your picks on the week

> I’ve found two classes I’d actually want to take. Now I want to see them next to each other. This is where the planner comes in.

*Open **Your plan**. Scroll to the first set of recommendations. Click **+** on **American Government** first, then **+** on **Mathematical Ideas**. Use **Add as an alternative** on **International Relations** to keep it as a backup.*

> There are my two picks. I’ll save International Relations as a backup because I’m still curious about it. And now that the two courses are on the calendar, there’s a problem. Look at Monday and Wednesday. They’re in the exact same time slot. I like both, so I’ll ask if there’s a way to take them together.

### 3:25–4:20 · Compare the sections and fix the clash

*Focus the chat box and send the next prompt with **⌘V**, then **Enter**.*

```text
Could I take that with Intro to American Government?
```

*Watch the two section checks in the activity panel. Expand **Checked your schedule** if it has collapsed.*

> That gives me a choice. Section A overlaps with Mathematical Ideas, but American Government also meets on Tuesday and Thursday. I’m okay with an earlier class if I can keep both.

*Press **⌘V**, then **Enter**. Watch American Government move to Tuesday and Thursday.*

```text
Can you make those fit in my plan?
```

> And there it goes. The math course stays where it was, American Government moved, and the overlap is gone. I can still change sections myself or move courses around from here.

### 4:20–5:00 · Leave with a draft

*If time allows, move International Relations onto the week and back to **Alternatives**. Then click **Summarize** and point to **Download PDF** once the preview opens.*

> I’m still deciding what the rest of my semester should look like. But now I’ve got a starting point and something I can take to my advisor. I could say, “I’m interested in math and politics, these are the two I’m thinking about, and here’s what my week looks like. What would you add?”

## If you need to jump ahead

Open the [completed walkthrough](https://course-advising-chatbot.us.reclaim.cloud/demo/class?scene=ready). Point to the two courses, American Government in section B, and International Relations in Alternatives. Open **Summarize** to finish.

## Intake during questions

Open **Set up profile** from the welcome screen in a separate demo tab if someone asks where the advisor gets its context. Alex’s profile shows that an incoming student can start without a major or course history.
