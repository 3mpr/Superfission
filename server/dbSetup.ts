import { fileURLToPath } from "node:url";
import chalk from "chalk";
import ora from "ora";
import { ModelStatic } from "sequelize";
import { Catalog, CatalogModel } from "./marketplace.js";

interface Items extends Omit<Catalog, "background_video" | "background_image"> {
    background_video?: string;
    background_image?: string;
}

async function installItems(db: ModelStatic<CatalogModel>, items: Items[]) {
    for (const item of items) {
        await db.create({
            package_name: item.package_name,
            title: item.title,
            image: item.image,
            author: item.author,
            version: item.version,
            description: item.description,
            tags: item.tags,
            payload: item.payload,
            background_video: item.background_video,
            background_image: item.background_image,
            type: item.type
        });
    }
}

async function setupDB(db: ModelStatic<CatalogModel>) {
    //We have some packages that need to be installed if they aren't.
    const items: Items[] = [
        {
            package_name: "com.nebula.gruvbox",
            title: "Gruvbox",
            image: "gruvbox.jpg",
            author: "Superfission",
            version: "1.0.0",
            description: "The gruvbox theme",
            tags: ["Theme", "Simple"],
            payload: "gruvbox.css",
            type: "theme"
        },
        {
            package_name: "com.nebula.oled",
            title: "Oled theme",
            image: "oled.jpg",
            author: "Superfission",
            version: "1.0.0",
            description: "A sleek & simple Oled theme for Superfission",
            tags: ["Theme", "Simple", "Sleek"],
            payload: "oled.css",
            type: "theme"
        },
        {
            package_name: "com.nebula.lightTheme",
            title: "Light Theme",
            image: "light.png",
            author: "Superfission",
            version: "1.0.0",
            description: "A sleek light theme for Superfission",
            tags: ["Theme", "Simple", "Light"],
            payload: "light.css",
            type: "theme"
        },
        {
            package_name: "com.nebula.retro",
            title: "Retro Theme",
            image: "retro.png",
            author: "Superfission",
            version: "1.0.0",
            description: "Give a retro look to Superfission",
            tags: ["Theme", "Simple", "Dark", "Retro"],
            payload: "retro.css",
            type: "theme"
        },
        {
            package_name: "com.superfission.midnightAurora",
            title: "Midnight Aurora",
            image: "preview.svg",
            author: "Superfission",
            version: "1.0.0",
            description: "A calm, deep blue-charcoal dark theme with soft aurora teal and violet accents",
            tags: ["Theme", "Dark"],
            payload: "midnight.css",
            type: "theme"
        },
        {
            package_name: "com.superfission.mocha",
            title: "Mocha",
            image: "preview.svg",
            author: "Superfission",
            version: "1.0.0",
            description: "Warm dark plum-charcoal theme with soft, muted lavender accents.",
            tags: ["Theme", "Dark", "Warm"],
            payload: "mocha.css",
            type: "theme"
        },
        {
            package_name: "com.superfission.evergreen",
            title: "Evergreen",
            image: "preview.svg",
            author: "Superfission",
            version: "1.0.0",
            description: "A calm, elegant dark theme in deep forest greens with warm off-white text, muted moss and sage accents, and a single sparing amber highlight.",
            tags: ["Theme", "Dark", "Green"],
            payload: "evergreen.css",
            type: "theme"
        },
        {
            package_name: "com.superfission.sakura",
            title: "Sakura",
            image: "preview.svg",
            author: "Superfission",
            version: "1.0.0",
            description: "A warm light theme with paper-white surfaces, soft ink text, and a muted rose accent inspired by sakura blossom.",
            tags: ["Theme", "Light"],
            payload: "sakura.css",
            type: "theme"
        },
        {
            package_name: "com.superfission.duskEmber",
            title: "Dusk Ember",
            image: "preview.svg",
            author: "Superfission",
            version: "1.0.0",
            description: "Warm charcoal-brown surfaces with muted ember amber and rosewood accents for a cozy evening feel.",
            tags: ["Theme", "Dark", "Warm"],
            payload: "dusk-ember.css",
            type: "theme"
        },
        {
            package_name: "com.superfission.solarizedSlate",
            title: "Solarized Slate",
            image: "preview.svg",
            author: "Superfission",
            version: "1.0.0",
            description: "A calm blue-slate dark theme with a muted cyan-teal accent and warm sand text, inspired by Solarized but cooler and desaturated.",
            tags: ["Theme", "Dark", "Slate"],
            payload: "solarized-slate.css",
            type: "theme"
        },
        /* {
            package_name: 'gyatt',
            title: 'gyatt',
            image: 'gyatt',
            author: "nebuka",
            version: "2",
            description: "e",
            tags: [ "e" ],
            payload: "gyatt.js",
            type: "plugin-page"
        } */
        //To add plugins: plugin types consist of plugin-sw (workerware) & plugin-page (uv.config.inject)
    ];
    const dbItems = await db.findAll();
    if (dbItems.length === 0) {
        const spinner = ora(chalk.hex("#7967dd")("Performing DB setup...")).start();
        await installItems(db, items);
        spinner.succeed(chalk.hex("#eb6f92")("DB setup complete!"));
    }
}

export { setupDB };
