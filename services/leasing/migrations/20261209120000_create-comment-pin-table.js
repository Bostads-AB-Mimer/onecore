/**
 * Personal pins on comments: a row means that user has pinned that comment.
 * The primary key (commentId, userId) makes pinning idempotent, and the
 * cascade removes every user's pins when the comment is deleted.
 * @param { import("knex").Knex } knex
 * @returns { Promise<void> }
 */
exports.up = function (knex) {
  return knex.raw(`
    CREATE TABLE comment_pin (
      commentId int NOT NULL REFERENCES comment(id) ON DELETE CASCADE,
      userId nvarchar(100) NOT NULL,
      createdAt datetimeoffset NOT NULL DEFAULT SYSDATETIMEOFFSET(),
      CONSTRAINT PK_comment_pin PRIMARY KEY (commentId, userId)
    );
  `)
}

/**
 * @param { import("knex").Knex } knex
 * @returns { Promise<void> }
 */
exports.down = function (knex) {
  return knex.raw(`
    DROP TABLE comment_pin;
  `)
}
