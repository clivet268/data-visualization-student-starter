# data-visualization-student-starter

Starter repository for student assignments for the data visualization course [Constructing Visualizations](https://github.com/curran/constructing-visualizations).

How to use, for the first assignment:

- Fork this repository
- Modify the content of `src/assignments/week-01` as the first assignment
- Deploy your project using GitHub Pages (you may need to change `base` in `vite.config.ts`, depending on your repository name)
- Submit the link to your repo and hosted site

How to use, for subsequent assignments:

- Add a new directory `src/assignments`, potentially by copying a previous assignment as a starter, or copying files in from `src/examples` in [constructing-visualizations](https://github.com/curran/constructing-visualizations)
- Update the index at `src/assignments/index.ts` to add the new listing
- Redeploy to GitHub pages
- Submit the link to your hosted assignment in GitHub pages


Spillover Features:

|_Site Analysis:
  |_It gives basic site location information, EPA identification and links to the EPA source so that it can be investigated further on the specifics and measurements
  
  |_Originally the plan was to draw from the datasets themselves.. but there is none! things are not standard so you have PDFS from the late 90s with no OCR parsing and nice 200 page pdfs with tons of charts and measurements from today, parsing that would be a project and a half and would require great care.

|_News Feed:
  |_A little news feed sourced from the Federal Register with some relevant keywords you can pick from or search for your own keywords, very nice that they provide this api 
  
|_Site Comparison:
  |_This is where most of in site analysis is, you can select a giventn area so assume youre doing a servey at tthe state level or looking at your town you can choose larege areas and fine ares, it the pulls directly from the epa api and then it will cache them so we can pull and update these thousands of entries live while not spamming them. so you select this site and it will show you a few things her oyu can see area by contaminant IN that site not area contaminated by that comtamininant. those specifics are broken down and not easily available on a mass scale but its still an interesting metric just make sure you know what it means. then we have site areas prretty sself explanityory but oyu can see in pin mode herewe can outline an area and you can see the area of a site or the sites versus the overall area. Then we have the mediums tab which has similar caveats to the contaminants view so this entire area isnt made up of the mediums but it can still be useful especially if a sit has jsut one medium, then you know it will be a fully accurate comparison. The timemline one is most interesting for large areas in my opinion because you can see different events in time and can make you think what events coinceded with these batches of additions to the superfund list
