module.exports = function (number)
{
	if (number == 0) {
		number = "99aab5";
	} else {
		number = number.toString(16);
		if (number.length == 5) {
			number = "0"+number;

		} else if (number.length == 4) {
			number = "00"+number;

		} else if (number.length == 3) {
			number = "000"+number;

		} else if (number.length == 2) {
			number = "0000"+number;

		} else if (number.length == 1) {
			number = "00000"+number;

		}
	}
	return number.toUpperCase();
};
