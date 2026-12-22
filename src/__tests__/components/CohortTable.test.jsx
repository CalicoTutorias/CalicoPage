/**
 * The cohort month arrives as the 1st at midnight UTC. In Bogotá (UTC−5) that
 * instant is still the previous month: the table must show the cohort's own.
 */

import React from 'react';
import { render, screen } from '@testing-library/react';
import CohortTable from '@/app/home/admin/_components/CohortTable';

const cohort = { cohortMonth: '2026-12-01T00:00:00.000Z', newStudents: 7, d30: 0, d60: 0, d90: 0, rate30: 0, rate60: 0, rate90: 0 };

it('test_should_show_the_cohort_month_and_not_the_previous_one', () => {
  render(<CohortTable cohorts={[cohort]} />);
  const cell = screen.getByText('7').closest('tr').firstElementChild;
  expect(cell).toHaveTextContent(/^Dec 26$/);
});
