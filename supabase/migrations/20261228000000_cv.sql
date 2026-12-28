-- The CV belongs to the person, not to one application. Name, phone and city are not repeated in it.
alter table screening.candidates add column cv jsonb;
