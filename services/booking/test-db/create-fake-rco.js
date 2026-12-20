require('dotenv').config()
const knex = require('knex')

const connection = {
  host: process.env.RCO_DATABASE__HOST,
  port: parseInt(process.env.RCO_DATABASE__PORT ?? '1433'),
  user: process.env.RCO_DATABASE__USER,
  password: process.env.RCO_DATABASE__PASSWORD,
  options: { trustServerCertificate: true },
}
const database = process.env.RCO_DATABASE__DATABASE

const tables = [
  `create table Users (
    PkUserNumber int identity(1,1) not null primary key,
    LastName nvarchar(100) null,
    Type int not null default 1,
    Status int not null default 0
  )`,
  `create table ZBookCardGroups (
    PkCardGroup int identity(1,1) not null primary key,
    FkUser int null
  )`,
  `create unique index ix_cards_fkuser on ZBookCardGroups (FkUser)`,
  `create table ZBookCardGroups_AccessGroups (
    FkCardGroup int null,
    FkAccessGroup int null
  )`,
  `create table AccessGroups (
    Number int identity(1,1) not null primary key,
    NumberType int null,
    Activedays nvarchar(15) null,
    Name nvarchar(64) null,
    Blocked int null,
    StartDate nvarchar(15) null,
    EndDate nvarchar(15) null,
    BookObjects ntext null,
    AccessMonth nvarchar(50) null,
    AccessMax nvarchar(50) null
  )`,
  `create table Selections (
    Number int identity(1,1) not null primary key,
    Name nvarchar(40) null,
    Type int null,
    Options ntext null,
    RaSystem int null
  )`,
  `create table ZBookObjectTypes (
    PkObjectType int identity(1,1) not null primary key,
    Name nvarchar(40) null,
    FkBookZone int null,
    FkCategorie int null,
    LocalId int null
  )`,
  `create table ZBookObjects (
    PkObject int identity(1,1) not null primary key,
    Name nvarchar(40) null,
    Options ntext null,
    FkObjectType int null,
    Unit int null,
    RaSystem int null
  )`,
  `create table ZBookArea (
    Number int identity(1,1) not null primary key,
    Unit int null,
    FkBookObject int null,
    FkCardGroup int null,
    BookDate nvarchar(8) null,
    Pass int null,
    Bits int null,
    RaStamp nvarchar(100) null,
    RaSecurityField nvarchar(100) null,
    RaSecurityGroups binary(32) null,
    State int null,
    IntervalId nvarchar(8) null
  )`,
  `create table VElsBookingSchedules (
    ExtraSchedule int null,
    PkSelection int null,
    DayNumber int null,
    SlotIndex int null,
    StartHour int null,
    StartMin int null,
    EndHour int null,
    EndMin int null,
    Bookable int null
  )`,
  `create table VElsDates (
    CalendarDate nvarchar(16) null,
    DayNumber int null,
    RaSystem int null
  )`,
]

const tableNames = [
  'Users',
  'ZBookCardGroups',
  'ZBookCardGroups_AccessGroups',
  'AccessGroups',
  'Selections',
  'ZBookObjectTypes',
  'ZBookObjects',
  'ZBookArea',
  'VElsBookingSchedules',
  'VElsDates',
]

const main = async () => {
  if (!database || !/^[A-Za-z0-9_]+$/.test(database)) {
    throw new Error('RCO_DATABASE__DATABASE must be a plain database name')
  }
  const server = knex({ client: 'mssql', connection })
  await server.raw(
    `if db_id('${database}') is null create database [${database}]`
  )
  await server.destroy()

  const db = knex({ client: 'mssql', connection: { ...connection, database } })
  for (const name of tableNames) {
    await db.raw(
      `if object_id('dbo.${name}') is not null drop table dbo.${name}`
    )
  }
  for (const statement of tables) {
    await db.raw(statement)
  }
  await db.destroy()
  console.log(`Fake RCO database ${database} is ready`)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
