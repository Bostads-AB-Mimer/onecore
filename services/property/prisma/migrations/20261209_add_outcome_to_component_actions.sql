-- Migration: add `outcome` (REPAIRED | REPLACED) to component_type_actions and
-- component_subtype_actions, what picking the action does to the component.
-- See MIM-2376 / EPIC MIM-2064. Run manually against each environment, after
-- 20261202_create_component_actions.sql and before 20261202_seed_component_actions.sql
-- (the seed writes outcome).
-- Existing rows get their outcome from the action name. Montering is REPAIRED except on
-- Brandvarnare, where it is REPLACED. A row whose name has no rule stops the migration
-- and the whole file rolls back; add the name below and run it again.
-- Safe to re-run: every change is guarded on sys.columns / sys.check_constraints, and
-- the backfill only touches rows whose outcome is NULL. Statements that reference the
-- column added in the same batch go through sp_executesql.

SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;

BEGIN TRANSACTION;

BEGIN TRY

  -- 1. component_type_actions
  IF COL_LENGTH('dbo.component_type_actions', 'outcome') IS NULL
    ALTER TABLE dbo.component_type_actions ADD outcome NVARCHAR(20) NULL;

  EXEC sp_executesql N'
    UPDATE a SET outcome = N''REPLACED''
    FROM dbo.component_type_actions a
    JOIN dbo.component_types t ON t.id = a.type_id
    WHERE a.outcome IS NULL
      AND a.name = N''Montering''
      AND LTRIM(RTRIM(t.typeName)) = N''Brandvarnare'';

    UPDATE dbo.component_type_actions
    SET outcome = CASE
      WHEN name IN (N''Byte'', N''Installation'', N''Läggning'', N''Målning'') THEN N''REPLACED''
      WHEN name IN (N''Reparation'', N''Montering'', N''Sotning'', N''Slipning'', N''Renovering'') THEN N''REPAIRED''
    END
    WHERE outcome IS NULL;

    IF EXISTS (SELECT 1 FROM dbo.component_type_actions WHERE outcome IS NULL)
      THROW 50000, ''component_type_actions has an action name with no outcome rule. Add it to 20261209_add_outcome_to_component_actions.sql.'', 1;
  ';

  IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID('dbo.component_type_actions') AND name = 'outcome' AND is_nullable = 1)
    EXEC sp_executesql N'ALTER TABLE dbo.component_type_actions ALTER COLUMN outcome NVARCHAR(20) NOT NULL;';

  IF NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = 'CK_component_type_actions_outcome')
    EXEC sp_executesql N'
      ALTER TABLE dbo.component_type_actions
        ADD CONSTRAINT CK_component_type_actions_outcome CHECK (outcome IN (N''REPAIRED'', N''REPLACED''));
    ';

  -- 2. component_subtype_actions
  IF COL_LENGTH('dbo.component_subtype_actions', 'outcome') IS NULL
    ALTER TABLE dbo.component_subtype_actions ADD outcome NVARCHAR(20) NULL;

  EXEC sp_executesql N'
    UPDATE a SET outcome = N''REPLACED''
    FROM dbo.component_subtype_actions a
    JOIN dbo.component_subtypes st ON st.id = a.subtype_id
    JOIN dbo.component_types t ON t.id = st.typeId
    WHERE a.outcome IS NULL
      AND a.name = N''Montering''
      AND LTRIM(RTRIM(t.typeName)) = N''Brandvarnare'';

    UPDATE dbo.component_subtype_actions
    SET outcome = CASE
      WHEN name IN (N''Byte'', N''Installation'', N''Läggning'', N''Målning'') THEN N''REPLACED''
      WHEN name IN (N''Reparation'', N''Montering'', N''Sotning'', N''Slipning'', N''Renovering'') THEN N''REPAIRED''
    END
    WHERE outcome IS NULL;

    IF EXISTS (SELECT 1 FROM dbo.component_subtype_actions WHERE outcome IS NULL)
      THROW 50000, ''component_subtype_actions has an action name with no outcome rule. Add it to 20261209_add_outcome_to_component_actions.sql.'', 1;
  ';

  IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID('dbo.component_subtype_actions') AND name = 'outcome' AND is_nullable = 1)
    EXEC sp_executesql N'ALTER TABLE dbo.component_subtype_actions ALTER COLUMN outcome NVARCHAR(20) NOT NULL;';

  IF NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = 'CK_component_subtype_actions_outcome')
    EXEC sp_executesql N'
      ALTER TABLE dbo.component_subtype_actions
        ADD CONSTRAINT CK_component_subtype_actions_outcome CHECK (outcome IN (N''REPAIRED'', N''REPLACED''));
    ';

  COMMIT TRANSACTION;
END TRY
BEGIN CATCH
  IF @@TRANCOUNT > 0 ROLLBACK TRANSACTION;
  THROW;
END CATCH;

-- Rollback (run by hand if the migration must be undone; drops every stored outcome):
--   IF EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = 'CK_component_subtype_actions_outcome')
--     ALTER TABLE dbo.component_subtype_actions DROP CONSTRAINT CK_component_subtype_actions_outcome;
--   IF COL_LENGTH('dbo.component_subtype_actions', 'outcome') IS NOT NULL
--     ALTER TABLE dbo.component_subtype_actions DROP COLUMN outcome;
--   IF EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = 'CK_component_type_actions_outcome')
--     ALTER TABLE dbo.component_type_actions DROP CONSTRAINT CK_component_type_actions_outcome;
--   IF COL_LENGTH('dbo.component_type_actions', 'outcome') IS NOT NULL
--     ALTER TABLE dbo.component_type_actions DROP COLUMN outcome;
