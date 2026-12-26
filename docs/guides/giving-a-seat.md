# Giving a class seat as a gift

One of three ways to give. See `gift-cards.md` for the other two.

| Gift | The buyer decides | The person gets |
|---|---|---|
| Gift card | an amount | money for classes or the shop |
| Class voucher | the kind of class | one class; they pick the date |
| **Saved seat** | the class and the date | a booked place, nothing to redeem |

## What the buyer sees

Class checkout starts with **Who is this seat for?** "Someone else, as a gift" asks for their name,
an optional message, and how they find out:

- **I will tell them** (the default): only the buyer is emailed, so it can stay a surprise.
- **Email them now**: asks for their email and sends them the class details and the message, never
  the price.

Either way the buyer's confirmation email has a **Print their card** button. It opens
`/gift-seat#<token>` on the admin app (public, no sign-in): one US Letter page with the names, the
message, the class and its date. There is no code on it, since the seat is already booked.

If staff move the seat to another class, the same link shows the new date. Once it is cancelled
there is no card to print.

## When it is not offered

- **A class that needs an agreement signed at checkout.** A buyer cannot sign for someone else.
- **Private hours**, which are one booking for a group.

An agreement that is signed later goes to the person coming: in their own email if we have it, and
in the buyer's email to pass on.

## Who hears what

| Email | Told by us | A surprise |
|---|---|---|
| Confirmation and receipt | buyer | buyer |
| Class details | the person coming | nobody (it is on the card) |
| Reminder on the day | the person coming | buyer, worded about their class |
| Review request the day after | nobody | nobody |

## For staff

The roster shows the person coming, with "Gift from <buyer>" under the name. The details say
whether it may still be a surprise. The buyer paid, so refunds and cancelling go through them.

## How it is stored

`gift` on the registration: `recipientName`, `recipientEmail`, `message`, `sendTo`, `printToken`.
`customerName` and `customerEmail` stay the buyer. Use `registrationAttendeeName()` wherever a list
means "who is coming".
