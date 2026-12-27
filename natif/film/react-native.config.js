module.exports = {
    dependency: {
        platforms: {
            kepler: {
                "autolink": {
                    "RelaisFilm": {
                        "libraryName": "libRelaisFilm.so",
                        "linkDynamic": true,
                        "provider": "application",
                        "components": [],
                        "turbomodules": [
                            "RelaisFilm"
                        ]
                    }
                }
            },
        },
    },
};