-- Bidding njangi: a new way to decide who collects, and the bid money itself. (Enum values need their own migration.)
alter type public.order_method add value if not exists 'bidding';
alter type public.ledger_kind add value if not exists 'bid';
