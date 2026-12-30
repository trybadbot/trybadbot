import { useEffect, useRef, useState } from 'react';

export default function customUseState(initialValues) {
    const [state, setState] = useState(initialValues);
    const mounted = useRef();

    useEffect(() => {
        mounted.current = true;

        return () => (mounted.current = false);
    }, []);

    return [
        state,
        (data, options = {}) => {
            if (!mounted.current) return;
            setState((previousState) => {
                if (typeof data === 'function') {
                    const finalData = data(previousState);
                    if (typeof finalData === 'object' && typeof previousState === 'object') {
                        if (Array.isArray(finalData)) {
                            return finalData;
                        } else {
                            return { ...previousState, ...finalData };
                        }
                    } else {
                        return finalData;
                    }
                } else {
                    if (options.skip) {
                        return data;
                    } else if (typeof data === 'object' && typeof data === typeof previousState) {
                        if (Array.isArray(data)) {
                            return data;
                        } else {
                            return { ...previousState, ...data };
                        }
                    } else {
                        return data;
                    }
                }
            });
        },
    ];
}
