-- name: InsertHistory :exec
insert into history (
    hash,
    sequence,
    created_at
) values (
    @hash,
    @sequence,
    @createdAt
);

-- name: InsertHistoryChangeEntity :exec
insert into history_change_entity (
    id,
    history_hash,
    entity_kind,
    entity_id,
    trait,
    language,
    change,
    author,
    source
) values (
    @id,
    @historyHash,
    @entityKind,
    @entityId,
    @trait,
    @language,
    @change,
    @author,
    @source
);

-- name: InsertHistoryChangeTraitDefinition :exec
insert into history_change_trait_definition (
    id,
    history_hash,
    entity_kind,
    trait,
    change,
    author
) values (
    @id,
    @historyHash,
    @entityKind,
    @trait,
    @change,
    @author
);

-- name: InsertHistoryChangeTraitTranslation :exec
insert into history_change_trait_translation (
    id,
    history_hash,
    entity_kind,
    trait,
    language,
    change,
    author
) values (
    @id,
    @historyHash,
    @entityKind,
    @trait,
    @language,
    @change,
    @author
);
