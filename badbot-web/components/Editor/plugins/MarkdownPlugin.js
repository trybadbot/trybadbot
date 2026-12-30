import { $setSelection } from 'lexical';
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext';
import { $convertFromMarkdownString, $convertToMarkdownString, TRANSFORMERS } from '@lexical/markdown';
import { useEffect } from 'react';

export default function MarkdownPlugin({ value }) {
    const [editor] = useLexicalComposerContext();

    useEffect(() => {
        editor.update(() => {
            const markdown = $convertToMarkdownString(TRANSFORMERS);
            if (markdown === value) return;
            $convertFromMarkdownString(value, TRANSFORMERS);
            $setSelection(null);
        });
    }, [value]);

    return null;
}
