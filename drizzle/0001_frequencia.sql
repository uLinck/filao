CREATE TABLE answer_frequency (
  day TEXT NOT NULL,
  question TEXT NOT NULL,
  answer TEXT NOT NULL,
  votes INTEGER NOT NULL,
  PRIMARY KEY (day, question, answer)
);
--> statement-breakpoint

-- The room update and its votes commit together.
CREATE TRIGGER count_answers_after_reveal
AFTER UPDATE OF state ON rooms
WHEN json_extract(OLD.state, '$.phase') = 'question'
 AND json_extract(NEW.state, '$.phase') = 'reveal'
 AND json_extract(OLD.state, '$.round') = json_extract(NEW.state, '$.round')
 AND json_type(NEW.state, '$.vote.day') = 'text'
 AND json_type(NEW.state, '$.vote.question') = 'text'
BEGIN
  INSERT INTO answer_frequency (day, question, answer, votes)
  SELECT json_extract(NEW.state, '$.vote.day'),
         json_extract(NEW.state, '$.vote.question'),
         json_extract(result.value, '$.name'),
         COUNT(*)
  FROM json_each(NEW.state, '$.results') AS result
  WHERE json_extract(result.value, '$.kind') IN ('correct', 'duplicate')
  GROUP BY json_extract(result.value, '$.name')
  ON CONFLICT (day, question, answer) DO UPDATE SET votes = answer_frequency.votes + excluded.votes;
END;
