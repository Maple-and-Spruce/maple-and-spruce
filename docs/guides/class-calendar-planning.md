# Planning the class calendar

Home asks about a month's classes when it is time to plan them, and is otherwise one quiet line. It
never publishes a class or emails anyone. Admins only.

![Home when it is time to plan a month, on invented classes](../design/class-calendar-home.png)

## For Katie and David

1. On an ordinary day Home shows one line: how many classes each of the next two months has.
2. About seven weeks before mid-month it asks: **Time to plan February**. **Plan February** opens the
   planning page. **Choose a day** makes it quiet for both of you until then.
3. The planning page (`/classes/plan?month=2027-02`) lists what is there, drafts to publish, and
   classes that filled before, each with a date to try. Ticking some and saving makes **drafts**;
   open each one to check and publish it. The dates avoid other classes, not lessons or your own
   plans, so check them.
4. If the month is still short five weeks before mid-month, Home asks once more. "4 is enough" is an
   answer, and it will not ask about that month again.

Drafts not yet published, classes filling slowly, and full classes with a waitlist are ordinary
Inbox items.

## The rules (approved by David, 2026-12-29)

| What | When | Where |
|---|---|---|
| Plan a month | Fewer than 6 classes start in it. From 49 to 35 days before the 15th | Home card |
| Still short | The same, from 35 days before the 15th until 3 weeks before the month ends | Home card |
| Draft to publish | 35 to 14 days before its first date | Inbox |
| Filling slowly | Under half full: 14 to 8 days out, or 26 to 14 for a series (3 or more meetings) | Inbox |
| Another date | A full class has 6 or more waiting and no open date of the same kind | Inbox |

Private hours never count. Guest classes do: they fill the calendar without Katie's hours, though the
shop keeps only about a quarter of their sales.

**Pottery is never suggested** while `POTTERY_ON_HOLD` is true. It matches on the class name. Set it
to false once the pottery checks are settled (decision due January 29, 2027).

Rules and numbers are in `libs/ts/domain/src/lib/class-planning.ts`. Answers are stored per month in
`classMonthPlans`.

## What the numbers rest on

From 46 classes run May to December 2026, analysed that December.

- **Solid:** classes filled about 87%, and November had both the most classes (9) and the best fill
  (92%). The number of classes listed drives sales.
- **Fair:** classes that sold well early were listed about 37 days ahead, slow ones about 29. That
  may not be the cause. 12 classes had 3 or fewer seats sold two weeks out and finished at 5.8 of 8
  on average, against 7.6 for those with 6 or more.
- **Weak:** the series window rests on 6 series. Weekdays filled 89% and weekends 75%, but only 6
  classes were on weekends.
- **Six is a floor, not a goal.** 2026 averaged about 6.4 a month. Six average classes do not cover
  the shop's monthly costs.

## Why it is quiet

A first version showed its advice every day it was true. Replayed over May 15 to December 29, 2026,
it would have shown on 177 of 229 days while only 32 things were new. So Home asks once, waits for
the day someone picks, and leaves the rest to the Inbox.
