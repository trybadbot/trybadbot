function formatAnswer(data) {
    let result;
    if (data.type === 'field') {
        result = { fields: formatField(data) }
    } else if (!data.type || data.type === 'text') {
        result = { description: formatText(data) };
    }
    result.title = data.title || data.replaceBotName(data.question);
    return result;
}

function formatField(data) {
    const fields = [];
    const { values, replaceBotName } = data;
    values.forEach((a) => {
        const { label, values, marker } = a;
        fields.push({
            name: replaceBotName(label),
            value: typeof (values) == 'string' ? `${marker == 'numeric' ? `${i + 1}.` : '-'} ${replaceBotName(values)}` : values.map((v, i) => `${marker == 'numeric' ? `${i + 1}.` : '-'} ${typeof (v) == 'object' ? formatText({ ...v, replaceBotName, prefix: ' ' }) : replaceBotName(v)}`).join('\n')
        });
    });
    return fields;
}

function formatText(data) {
    let { text, values, marker, note, replaceBotName, prefix = '' } = data;
    values = typeof (values) == "string" ? `${prefix.repeat(2)} ${replaceBotName(values)}` : values.map((a, i) => `${prefix.repeat(2)}${values?.length > 1 ? marker == 'numeric' ? `${i + 1}.` : '-' : ''} ${typeof (a) == 'object' ? formatText({ ...a, replaceBotName, prefix: !!prefix ? prefix.repeat(2) : " " }) : `${replaceBotName(a)}`}`).join('\n');
    if (text) values = `${text}\n${values}`;
    if (note) values = `${values}\n\n${note}`;
    return values;
}


module.exports = {
    formatAnswer
};
