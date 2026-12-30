module.exports = {
    dependency: {
        platforms: {
            kepler: {
                "autolink": {
                    "ServeurCle": {
                        "libraryName": "libServeurCle.so",
                        "linkDynamic": true,
                        "provider": "application",
                        "components": [],
                        "turbomodules": [
                            "ServeurCle"
                        ]
                    }
                }
            },
        },
    },
};