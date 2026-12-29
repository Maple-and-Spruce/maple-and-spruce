# Class calendar advice on Home

A strip at the top of the admin Home page that says when classes need to be published, and what to
do next. At most one line per rule. It is gone when nothing is needed. Admins only.

![The strip with all four lines, on invented classes](../design/class-calendar-advice.png)

It only reads and advises. It publishes nothing and emails no one.

## The rules (approved by David, 2026-12-29)

| Line | Shows when | Next step |
|---|---|---|
| Thin month | Fewer than 6 classes start in the month. From 7 weeks before the 15th, due 5 weeks before it, until a new date would have under 3 weeks to sell | Publish that month's drafts, then add dates |
| Waiting draft | A draft is 14 to 35 days away | Publish it or move the date |
| Slow class | Under half full: 14 to 8 days out, or 26 to 14 days for a series (3 or more meetings). The last week is on Classes this week | Email past waitlisters if there are any, else share or post it |
| Demand | A full class has 6 or more waiting and no open date of the same kind | Add another date |

Private hours never count. Guest classes do: they fill the calendar without Katie's hours, though
the shop keeps only about a quarter of their sales.

**Pottery is never suggested** while `POTTERY_ON_HOLD` is true. It matches on the class name. Set it
to false once the pottery checks are settled (decision due January 29, 2027).

The numbers are constants at the top of
`apps/maple-spruce/src/components/dashboard/class-advice-view.ts`.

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

## Replay

Run day by day over May 15 to December 29, 2026, counting each class as listed from the day it was
created (publish dates are not stored; drafts and waitlists could not be replayed):

- The strip would have shown on 177 of 229 days. The thin-month line showed on 158 of them, because
  every month from June 2026 was still short of 6 when its window opened.
- 18 different classes would have been called slow.
