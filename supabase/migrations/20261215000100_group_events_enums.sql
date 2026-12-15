-- Group events: spending lines and new kinds of event. (Enum values need their own migration.)
alter type public.ledger_kind add value if not exists 'event_expense';
alter type public.event_kind add value if not exists 'party';
alter type public.event_kind add value if not exists 'anniversary';
alter type public.event_kind add value if not exists 'visit';
