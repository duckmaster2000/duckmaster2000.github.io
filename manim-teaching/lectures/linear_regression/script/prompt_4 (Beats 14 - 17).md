Beat 14 (Overfitting):
1. We start this beat by creating a new plot, on the y axis is loss and the x is degree -- the data from the previous section on overfitting is still shown to the side.
2. As we transition, each time we show on the plot of the data the next degree best fit and on the degree vs loss plot we show the next point on both a training loss and testing loss line.
3. Once we have up to degree 7 filled in, fade out the data plot and have the degree vs loss plot fill the screen
4. add a dashed vertical line at degree 5, then after a transition add some headroom and add the text "stop here?" above the dashed line.
5. Then zoom out on the plot and add dotted estimated continuations for the test and training loss lines, the test loss should predict a linear increase from its previous jump.
6. Now add another estimated test loss, but this time curving down. Add a question mark between these too estimated futures.

Beat 15 (regularization intro):
1. Start by fading to the 5-th degree data we had before with no lines of best fit
2. Draw out 7-th degree fit on the data, then after a transition make room on the right hand side to add "exactly one" and an arrow pointing at this line
3. Next draw an 8-th degree polynomial fit to this data, it should start in the upper left of the plot and hit every point
4. Then draw another (in the same color (blue) but gradiated slightly) which starts in the bottom left.
5. Now draw a dozen more simultaneously, each with a starting point between the first two
6. Add the text infinitely many on the right pointing at some of the 8-th degree fits.
7. Fade the 7-th degree, the text on the right, resize so the plot fills the screen and remove the legend
8. Now, redraw (as in draw over the existing still drawn line) the first of the 8-th degree fits (make sure it has high magnitude weights) in a different color, Fade all others into gray in the background before this.
9. Do the same with the one with the lowest test loss (the test points should not be drawn at this point), but keep the previously highlighted fit colorful.
10. Add in some test datapoints and do the sequence to create the MSE test loss bars for each. 
11. Fade the bar away, then write (in the corresponding color for each) the formula for each fit. To do this transition first fade the bar on the right, and adjust the shape of the plot so that it fills horizontally but now leaves a gap below large enough for both formulas. For the formulas round the coefficients to 2 digits of precision and don't allow any weights that are too large for these fits, though one should have noticably larger weights than the other.
12. Now make room to the right of the equations and starting with the low magnitude coeff one, right an equation for the sum of the absolute value of the weights =, then after a transition give the value, next do the same for the higher magnitude one.
13. Fade these both away, resize the plot, then add a color bar to the right hand side of the plot from blue (low) to red (high) with the label being the formula for the sum of the absolute value of the weights.
14. Redraw each of the 8-deg fits simultaneously coloring them appropriately based on their weights summed absolute value.

Beat 16 (regularized best fit derivation):
1. We will now transition to another of the derivation slides, at the top we will have out model's equation: yhat = phi (x) w -- followed by our normal MSE loss.
2. Now we modify our loss function by adding to the end the formula for the sum of absolute values of the weights (we won't use norm notation right now)
3. After this, we will fade in a lambda scaling factor in front of this expression. Then we color it purple, box highlight it and add text with an arrow pointing to the lambda saying "hyperparameter".
4. Fade out the hyperparameter text and arrow, then change the absolute value to a squaring
5. Lastly, change lambda to lambda/2
6. Now from this point we go through the derivation to find the minimum of this new loss function. Complete this entire derivation until the optimal weights are found.
7. Now we return to the degree vs loss plot.
8. we fade back in the train loss curve and then draw an unregularized test loss curve up to degree 7, then after another transition continues to degree 10
9. Now we add a legend for regularized and unregularized and then draw a regularized test loss curve (that is the test loss w/o regularization of a model fit to regularized MSE with a chosen lambda value) up to degree 7. After a transition continue to degree 10. 

Beat 17 (Other basis expansions):
1.  We start with a new data plot, we then add the data in, sample from a somewhat complex (i.e. linear combination of sins and cosines) curve in a fixed range.
2.  Draw in a few different polynomial models, adding a legend as needed. There should be a couple different degrees and the highest degree used should have a regularized version.
3. Now, zoom out from the current range of data (have the fit lines extend accordingly)
4. Add in new test points that extend the data out of the original range to fill the plot now zoomed out -- make sure that it is obvious that all of the given models fail horribly on this data (just by having them distant, dont actually calculate MSE or draw anything)
5. Now fade out all of these fits 
6. Add headroom above and add the formula yhat = phi(X) W and phi(X) = 
7. Now we will fill in a sequence of values as we add each them to our basis expansion we draw the line of best fit for that given phi. The end phi (X) will be phi(X) = [1, sin(x), cos(x), sin(2x), cos(2x), sin(3x), cos(3x)]. This should result in 4 lines of best fit being drawn corresponding to:
   1. phi(x) = [1, sin(x)]
   2. phi(x) = [1, sin(x), cos(x)]
   3. phi(x) = [1, sin(x), cos(x), sin(2x), cos(2x)]
   4. phi(x) = [1, sin(x), cos(x), sin(2x), cos(2x), sin(3x), cos(3x)]
8. The final one should be a very close fit -- as these all load in do the fade on all previous ones that we did before for the degree plot
9. Now fade out the fits and data and add new data that is sampled from a linear combination of e^x, cos(x), x^3, and 1/x.
10. Change the basis above to reflect this (i.e. phi(X) = [1, x^3, 1/x, cos(x), e^x]) and then draw the line of best fit showing that it matches very well.

