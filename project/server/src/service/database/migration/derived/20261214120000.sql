-- when `derived_device` was last derived, written along with it
create table derived_device_derivation (
    id integer primary key not null check (id = 1),
    -- unix epoch milliseconds
    derived_at integer not null
) strict;
