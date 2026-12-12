-- name: GetHistory :one
select
    hash,
    sequence
from
    history
where
    hash = @hash;

-- name: GetHistoryLatest :one
select
    hash,
    sequence
from
    history
order by
    sequence desc
limit 1;

-- name: GetHistoryTraits :many
-- column: language text
-- definitions (`language` being null, `value` jsonc) and translations (`value` json) as of the commit at @sequence, head_trait_definition / head_trait_translation only reflect the latest commit
select
    entity_kind,
    trait,
    language,
    value
from (
    select
        ht.entity_kind,
        ht.trait,
        null language,
        ht.change ->> '$.kind' kind,
        ht.change ->> '$.value' value,
        row_number() over (
            partition by ht.entity_kind, ht.trait
            order by h.sequence desc
        ) recency
    from
        history_change_trait_definition ht join history h on (
            ht.history_hash = h.hash
        )
    where
        h.sequence <= @sequence
    union all
    select
        ht.entity_kind,
        ht.trait,
        ht.language,
        ht.change ->> '$.kind' kind,
        ht.change -> '$.value' value,
        row_number() over (
            partition by ht.entity_kind, ht.trait, ht.language
            order by h.sequence desc
        ) recency
    from
        history_change_trait_translation ht join history h on (
            ht.history_hash = h.hash
        )
    where
        h.sequence <= @sequence
)
where
    recency = 1 and
    kind != 'removed';
