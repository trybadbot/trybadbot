function getWeekDatesOfMonth(weekNumber) {
  const today = new Date();
  const year = today.getFullYear();
  const month = today.getMonth();
  const daysInMonth = new Date(year, month + 1, 0).getDate(); // Last day of the current month
  const startDate = new Date(year, month, (weekNumber - 1) * 7 + 1);
  const endDate = new Date(
    year,
    month,
    Math.min(weekNumber * 7, daysInMonth),
    23,
    59,
    59,
    999
  );
  const isValidWeek = (date) => date.getMonth() === month;
  return {
    startTime: isValidWeek(startDate) ? startDate : null,
    endTime: isValidWeek(endDate) ? endDate : null,
  };
}

module.exports = getWeekDatesOfMonth;
