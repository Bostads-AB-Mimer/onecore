-- Migration: create component_type_actions and component_subtype_actions, the list of
-- actions (Byte, Reparation, ...) an inspector can pick for a component of a given type.
-- A subtype list, when it has rows, replaces the type list.
-- See MIM-2283 / EPIC MIM-2064. Run manually against each environment.
-- Safe to re-run: every CREATE is guarded by IF NOT EXISTS on sys.tables / sys.indexes.
-- Two tables rather than one with two nullable FKs: each has a single cascade path.

SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;

BEGIN TRANSACTION;

BEGIN TRY

  IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'component_type_actions')
  BEGIN
    CREATE TABLE dbo.component_type_actions (
      id          UNIQUEIDENTIFIER NOT NULL CONSTRAINT DF_component_type_actions_id DEFAULT NEWID(),
      type_id     UNIQUEIDENTIFIER NOT NULL,
      name        NVARCHAR(100)    NOT NULL,
      created_at  DATETIME         NOT NULL CONSTRAINT DF_component_type_actions_created_at DEFAULT GETDATE(),
      CONSTRAINT PK_component_type_actions PRIMARY KEY (id),
      CONSTRAINT FK_component_type_actions_type
        FOREIGN KEY (type_id) REFERENCES dbo.component_types (id)
        ON DELETE CASCADE ON UPDATE NO ACTION
    );
  END

  IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id = OBJECT_ID('dbo.component_type_actions') AND name = 'UX_component_type_actions_type_name')
  BEGIN
    EXEC sp_executesql N'CREATE UNIQUE NONCLUSTERED INDEX UX_component_type_actions_type_name ON dbo.component_type_actions (type_id, name);';
  END

  IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'component_subtype_actions')
  BEGIN
    CREATE TABLE dbo.component_subtype_actions (
      id          UNIQUEIDENTIFIER NOT NULL CONSTRAINT DF_component_subtype_actions_id DEFAULT NEWID(),
      subtype_id  UNIQUEIDENTIFIER NOT NULL,
      name        NVARCHAR(100)    NOT NULL,
      created_at  DATETIME         NOT NULL CONSTRAINT DF_component_subtype_actions_created_at DEFAULT GETDATE(),
      CONSTRAINT PK_component_subtype_actions PRIMARY KEY (id),
      CONSTRAINT FK_component_subtype_actions_subtype
        FOREIGN KEY (subtype_id) REFERENCES dbo.component_subtypes (id)
        ON DELETE CASCADE ON UPDATE NO ACTION
    );
  END

  IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id = OBJECT_ID('dbo.component_subtype_actions') AND name = 'UX_component_subtype_actions_subtype_name')
  BEGIN
    EXEC sp_executesql N'CREATE UNIQUE NONCLUSTERED INDEX UX_component_subtype_actions_subtype_name ON dbo.component_subtype_actions (subtype_id, name);';
  END

  COMMIT TRANSACTION;
END TRY
BEGIN CATCH
  IF @@TRANCOUNT > 0 ROLLBACK TRANSACTION;
  THROW;
END CATCH;

-- Rollback (run by hand if the migration must be undone; deletes all action lists):
--   IF OBJECT_ID('dbo.component_subtype_actions') IS NOT NULL DROP TABLE dbo.component_subtype_actions;
--   IF OBJECT_ID('dbo.component_type_actions') IS NOT NULL DROP TABLE dbo.component_type_actions;
